using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
using Jellyfin.Data;
using Jellyfin.Data.Enums;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Database.Implementations.Enums;
using Jellyfin.Plugin.Wrapped.Data;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Entities.Audio;
using MediaBrowser.Controller.Entities.Movies;
using MediaBrowser.Controller.Entities.TV;
using MediaBrowser.Controller.Library;
using MediaBrowser.Model.Entities;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.Wrapped.Stats;

/// <summary>
/// Turns play history into a year in review.
/// Sources, best first: the Playback Reporting database (if installed), Wrapped's own recorder,
/// and for anything not covered by those, Jellyfin's own "played" flags with their last played date.
/// </summary>
public sealed class WrappedStatsService
{
    private static readonly TimeSpan CacheFor = TimeSpan.FromHours(1);

    private static readonly Regex EpisodeNameRx = new(
        @"^(?<series>.+?)\s+-\s+s(?<season>\d+)e(?<ep>\d+)(?:\s+-\s+(?<title>.+))?$",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private readonly ILibraryManager _library;
    private readonly IUserManager _users;
    private readonly IUserDataManager _userData;
    private readonly PlayHistoryStore _store;
    private readonly PlaybackReportingReader _reporting;
    private readonly ILogger<WrappedStatsService> _logger;
    private readonly ConcurrentDictionary<string, (DateTime At, object Value)> _cache = new();

    /// <summary>Initializes a new instance of the <see cref="WrappedStatsService"/> class.</summary>
    /// <param name="library">Library manager.</param>
    /// <param name="users">User manager.</param>
    /// <param name="userData">User data manager.</param>
    /// <param name="store">Wrapped history store.</param>
    /// <param name="reporting">Playback Reporting reader.</param>
    /// <param name="logger">Logger.</param>
    public WrappedStatsService(
        ILibraryManager library,
        IUserManager users,
        IUserDataManager userData,
        PlayHistoryStore store,
        PlaybackReportingReader reporting,
        ILogger<WrappedStatsService> logger)
    {
        _library = library;
        _users = users;
        _userData = userData;
        _store = store;
        _reporting = reporting;
        _logger = logger;
    }

    private static Configuration.PluginConfiguration Config => Plugin.Instance?.Configuration ?? new Configuration.PluginConfiguration();

    /// <summary>Gets a user by id.</summary>
    /// <param name="id">User id.</param>
    /// <returns>The user or null.</returns>
    public User? GetUser(Guid id) => _users.GetUserById(id);

    /// <summary>Gets the users that count toward server totals: everyone who is not disabled.</summary>
    /// <returns>Users.</returns>
    /// <remarks>Hidden users still count; Jellyfin hides new users from the sign in screen by default.</remarks>
    public IReadOnlyList<User> GetCountedUsers()
        => AllUsers()
            .Where(u => !u.HasPermission(PermissionKind.IsDisabled))
            .ToList();

    /// <summary>Builds the year in review for one user, or for the whole server when <paramref name="userId"/> is null.</summary>
    /// <param name="year">Calendar year (server local time).</param>
    /// <param name="userId">User id, or null for server wide.</param>
    /// <param name="includeUserBreakdown">Whether to list per user totals (admins only).</param>
    /// <returns>The stats.</returns>
    public WrappedStats GetStats(int year, Guid? userId, bool includeUserBreakdown)
        => GetStatsInternal(year, userId, includeUserBreakdown, includePreviousYear: true);

    private WrappedStats GetStatsInternal(int year, Guid? userId, bool includeUserBreakdown, bool includePreviousYear)
    {
        var cfg = Config;
        var key = string.Create(
            CultureInfo.InvariantCulture,
            $"stats|{year}|{userId?.ToString("N") ?? "server"}|{includeUserBreakdown}|{includePreviousYear}|{cfg.MinPlayPercent}|{cfg.EnableDurationCap}");
        if (_cache.TryGetValue(key, out var hit) && DateTime.UtcNow - hit.At < CacheFor)
        {
            return (WrappedStats)hit.Value;
        }

        IReadOnlyList<User> users = userId is Guid id
            ? (_users.GetUserById(id) is User u ? new[] { u } : Array.Empty<User>())
            : GetCountedUsers();

        var sources = new SortedSet<string>(StringComparer.Ordinal);
        var events = LoadEvents(year, users, sources);
        var stats = Build(year, events, users, includeUserBreakdown, includeDevices: userId is not null);
        stats.Scope = userId is null ? "server" : "user";
        stats.UserId = userId?.ToString("N");
        stats.UserName = userId is null ? null : users.FirstOrDefault()?.Username;
        stats.Sources = sources.ToList();
        stats.Estimated = sources.Contains("userdata");

        if (includePreviousYear && stats.Totals.Minutes > 0)
        {
            var prev = GetStatsInternal(year - 1, userId, includeUserBreakdown: false, includePreviousYear: false);
            if (prev.Totals.Minutes > 0)
            {
                var delta = stats.Totals.Minutes - prev.Totals.Minutes;
                var pct = (int)Math.Round(delta * 100.0 / prev.Totals.Minutes);
                stats.PreviousYear = new YearComparison
                {
                    Year = year - 1,
                    Minutes = prev.Totals.Minutes,
                    DeltaMinutes = delta,
                    PercentChange = pct
                };
            }
        }

        _cache[key] = (DateTime.UtcNow, stats);
        return stats;
    }

    /// <summary>Lists the years that have any history for this user (or the server), newest first.</summary>
    /// <param name="userId">User id or null for server wide.</param>
    /// <returns>Years.</returns>
    public List<int> GetYears(Guid? userId)
    {
        var key = "years|" + (userId?.ToString("N") ?? "server");
        if (_cache.TryGetValue(key, out var hit) && DateTime.UtcNow - hit.At < CacheFor)
        {
            return (List<int>)hit.Value;
        }

        var years = new SortedSet<int>();
        var ids = userId is Guid id ? new HashSet<Guid> { id } : GetCountedUsers().Select(u => u.Id).ToHashSet();

        foreach (var e in _store.ReadAll())
        {
            if (ids.Contains(e.UserId))
            {
                years.Add(e.DateUtc.ToLocalTime().Year);
            }
        }

        if (Config.UsePlaybackReporting && _reporting.DatabasePath is not null)
        {
            foreach (var e in _reporting.Read(new DateTime(2000, 1, 1, 0, 0, 0, DateTimeKind.Local), DateTime.Now.AddDays(1)))
            {
                if (ids.Contains(e.UserId))
                {
                    years.Add(e.DateUtc.ToLocalTime().Year);
                }
            }
        }

        foreach (var uid in ids)
        {
            var user = _users.GetUserById(uid);
            if (user is null)
            {
                continue;
            }

            foreach (var (_, data) in PlayedItems(user))
            {
                if (data.LastPlayedDate is DateTime d)
                {
                    years.Add(AsUtc(d).ToLocalTime().Year);
                }
            }
        }

        years.Add(DateTime.Now.Year);
        var list = years.Reverse().ToList();
        _cache[key] = (DateTime.UtcNow, list);
        return list;
    }

    private IEnumerable<User> AllUsers()
    {
#if NET10_0_OR_GREATER
        return _users.GetUsers();
#else
        // 10.11.0 has a Users property; later 10.11 releases replaced it with GetUsers().
        // Look up whichever this server has so one build works on every 10.11 release.
        var type = _users.GetType();
        var method = type.GetMethod("GetUsers", Type.EmptyTypes);
        if (method is not null)
        {
            return (IEnumerable<User>)method.Invoke(_users, null)!;
        }

        var prop = type.GetProperty("Users");
        return prop is not null ? (IEnumerable<User>)prop.GetValue(_users)! : Array.Empty<User>();
#endif
    }

    private static DateTime AsUtc(DateTime d) => d.Kind == DateTimeKind.Unspecified ? DateTime.SpecifyKind(d, DateTimeKind.Utc) : d.ToUniversalTime();

    private static string Day(DateTime local) => local.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static int Minutes(double seconds) => (int)Math.Round(seconds / 60.0);

    private static double CapMultiplier(double runtimeHours)
        => Math.Max((10.0 - Math.Log10(runtimeHours / 2.0 + 1.0 / 60.0)) / 8.0, 1.05);

    private static bool MatchesKind(BaseItem item, string? kind)
    {
        if (string.IsNullOrWhiteSpace(kind))
        {
            return item is Movie or Episode or Audio;
        }

        return kind.ToUpperInvariant() switch
        {
            "MOVIE" => item is Movie,
            "EPISODE" => item is Episode,
            "AUDIO" => item is Audio,
            _ => false
        };
    }

    private BaseItem? FindByNameFallback(PlayEvent e)
    {
        if (string.IsNullOrWhiteSpace(e.Name))
        {
            return null;
        }

        try
        {
            if (string.Equals(e.Kind, "Episode", StringComparison.OrdinalIgnoreCase))
            {
                var match = EpisodeNameRx.Match(e.Name);
                if (!match.Success)
                {
                    return null;
                }

                var seriesName = match.Groups["series"].Value.Trim();
                int season = int.Parse(match.Groups["season"].Value, CultureInfo.InvariantCulture);
                int epNum = int.Parse(match.Groups["ep"].Value, CultureInfo.InvariantCulture);

                var series = _library.GetItemList(new InternalItemsQuery
                {
                    IncludeItemTypes = new[] { BaseItemKind.Series },
                    Name = seriesName,
                    Recursive = true,
                    IsVirtualItem = false
                }).FirstOrDefault();

                if (series is null)
                {
                    return null;
                }

                return _library.GetItemList(new InternalItemsQuery
                {
                    IncludeItemTypes = new[] { BaseItemKind.Episode },
                    AncestorIds = new[] { series.Id },
                    ParentIndexNumber = season,
                    IndexNumber = epNum,
                    Recursive = true,
                    IsVirtualItem = false
                }).FirstOrDefault();
            }

            if (string.Equals(e.Kind, "Movie", StringComparison.OrdinalIgnoreCase))
            {
                return _library.GetItemList(new InternalItemsQuery
                {
                    IncludeItemTypes = new[] { BaseItemKind.Movie },
                    Name = e.Name,
                    Recursive = true,
                    IsVirtualItem = false
                }).FirstOrDefault();
            }

            if (string.Equals(e.Kind, "Audio", StringComparison.OrdinalIgnoreCase))
            {
                return _library.GetItemList(new InternalItemsQuery
                {
                    IncludeItemTypes = new[] { BaseItemKind.Audio },
                    Name = e.Name,
                    Recursive = true,
                    IsVirtualItem = false
                }).FirstOrDefault();
            }
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Fallback lookup failed for {Kind} {Name}", e.Kind, e.Name);
        }

        return null;
    }

    private IEnumerable<(BaseItem Item, UserItemData Data)> PlayedItems(User user)
    {
        IReadOnlyList<BaseItem> items;
        try
        {
            items = _library.GetItemList(new InternalItemsQuery(user)
            {
                IncludeItemTypes = new[] { BaseItemKind.Movie, BaseItemKind.Episode },
                IsPlayed = true,
                Recursive = true,
                IsVirtualItem = false
            });
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Wrapped could not list played items for {User}", user.Username);
            yield break;
        }

        foreach (var item in items)
        {
            var data = _userData.GetUserData(user, item);
            if (data is not null)
            {
                yield return (item, data);
            }
        }
    }

    private List<PlayEvent> LoadEvents(int year, IReadOnlyList<User> users, ISet<string> sources)
    {
        var ids = users.Select(u => u.Id).ToHashSet();
        var from = new DateTime(year, 1, 1, 0, 0, 0, DateTimeKind.Local);
        var to = from.AddYears(1);

        List<PlayEvent> events = new();
        if (Config.UsePlaybackReporting && _reporting.DatabasePath is not null)
        {
            events = _reporting.Read(from, to).Where(e => ids.Contains(e.UserId)).ToList();
            if (events.Count > 0)
            {
                sources.Add("playbackReporting");
            }
        }

        if (events.Count == 0)
        {
            events = _store.ReadYear(year).Where(e => ids.Contains(e.UserId)).ToList();
            if (events.Count > 0)
            {
                sources.Add("recorder");
            }
        }

        // Only fall back to Jellyfin's own played flags when neither log source has events for this year.
        if (events.Count == 0)
        {
            foreach (var user in users)
            {
                foreach (var (item, data) in PlayedItems(user))
                {
                    if (data.LastPlayedDate is not DateTime d)
                    {
                        continue;
                    }

                    var utc = AsUtc(d);
                    if (utc.ToLocalTime().Year != year)
                    {
                        continue;
                    }

                    var runtime = TimeSpan.FromTicks(item.RunTimeTicks ?? 0).TotalSeconds;
                    if (runtime < 60)
                    {
                        continue;
                    }

                    var ep = item as Episode;
                    events.Add(new PlayEvent
                    {
                        UserId = user.Id,
                        ItemId = item.Id,
                        DateUtc = utc,
                        Seconds = runtime,
                        Name = item.Name,
                        Kind = item is Movie ? "Movie" : "Episode",
                        SeriesId = ep?.SeriesId,
                        SeriesName = ep?.SeriesName,
                        Source = "userdata"
                    });
                    sources.Add("userdata");
                }
            }
        }

        return events;
    }

    private ItemMeta Resolve(PlayEvent e, Dictionary<Guid, ItemMeta> cache)
    {
        if (cache.TryGetValue(e.ItemId, out var known))
        {
            return known;
        }

        BaseItem? item = null;
        try
        {
            var candidate = _library.GetItemById(e.ItemId);
            if (candidate is not null && MatchesKind(candidate, e.Kind))
            {
                item = candidate;
            }
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Item {Id} could not be loaded", e.ItemId);
        }

        if (item is null)
        {
            item = FindByNameFallback(e);
        }

        ItemMeta meta;
        if (item is Episode ep)
        {
            var series = ep.SeriesId != Guid.Empty ? _library.GetItemById(ep.SeriesId) : null;
            var genres = series?.Genres is { Length: > 0 } sg ? sg : ep.Genres ?? Array.Empty<string>();
            string? image = series is not null && series.HasImage(ImageType.Primary, 0) ? series.Id.ToString("N")
                : ep.HasImage(ImageType.Primary, 0) ? ep.Id.ToString("N") : null;
            meta = new ItemMeta(
                ep.Name ?? e.Name ?? "Episode",
                "Episode",
                ep.SeriesId != Guid.Empty ? ep.SeriesId.ToString("N") : "name:" + (ep.SeriesName ?? e.SeriesName ?? ep.Name),
                series?.Name ?? ep.SeriesName ?? e.SeriesName ?? "Unknown show",
                genres,
                series?.ProductionYear,
                image,
                EpisodeLabel(ep.ParentIndexNumber, ep.IndexNumber),
                TimeSpan.FromTicks(ep.RunTimeTicks ?? 0).TotalSeconds,
                true,
                Array.Empty<string>(),
                null,
                null);
        }
        else if (item is Audio au)
        {
            var album = au.ParentId != Guid.Empty ? _library.GetItemById(au.ParentId) : null;
            string? image = album is not null && album.HasImage(ImageType.Primary, 0) ? album.Id.ToString("N")
                : au.HasImage(ImageType.Primary, 0) ? au.Id.ToString("N") : null;

            var credits = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            if (au.Artists is not null)
            {
                foreach (var a in au.Artists)
                {
                    if (!string.IsNullOrWhiteSpace(a))
                    {
                        credits.Add(a.Trim());
                    }
                }
            }

            if (credits.Count == 0 && au.AlbumArtists is not null)
            {
                foreach (var a in au.AlbumArtists)
                {
                    if (!string.IsNullOrWhiteSpace(a))
                    {
                        credits.Add(a.Trim());
                    }
                }
            }

            try
            {
                foreach (var person in _library.GetPeople(au))
                {
                    if (person.Type == PersonKind.Composer && !string.IsNullOrWhiteSpace(person.Name))
                    {
                        credits.Add(person.Name.Trim());
                    }
                }
            }
            catch (Exception ex)
            {
                _logger.LogDebug(ex, "Could not load people for audio item {Id}", au.Id);
            }

            var albumName = album?.Name ?? au.Album;
            var albumKey = album is not null ? album.Id.ToString("N")
                : (!string.IsNullOrWhiteSpace(albumName) ? "album:" + albumName.Trim() : null);

            meta = new ItemMeta(
                au.Name ?? e.Name ?? "Track",
                "Audio",
                null,
                null,
                au.Genres ?? Array.Empty<string>(),
                au.ProductionYear,
                image,
                null,
                TimeSpan.FromTicks(au.RunTimeTicks ?? 0).TotalSeconds,
                true,
                credits.ToArray(),
                albumKey,
                string.IsNullOrWhiteSpace(albumName) ? null : albumName.Trim());
        }
        else if (item is Movie mv)
        {
            meta = new ItemMeta(
                mv.Name ?? e.Name ?? "Movie",
                "Movie",
                null,
                null,
                mv.Genres ?? Array.Empty<string>(),
                mv.ProductionYear,
                mv.HasImage(ImageType.Primary, 0) ? mv.Id.ToString("N") : null,
                null,
                TimeSpan.FromTicks(mv.RunTimeTicks ?? 0).TotalSeconds,
                true,
                Array.Empty<string>(),
                null,
                null);
        }
        else
        {
            // The item is gone from the library (or type didn't match). Keep what the history remembers.
            bool isAudio = string.Equals(e.Kind, "Audio", StringComparison.OrdinalIgnoreCase);
            bool isEpisode = string.Equals(e.Kind, "Episode", StringComparison.OrdinalIgnoreCase);
            string kind = isAudio ? "Audio" : (isEpisode ? "Episode" : "Movie");
            string? seriesName = e.SeriesName;
            string name = e.Name ?? kind;
            if (isEpisode && seriesName is null && name.Contains(" - ", StringComparison.Ordinal))
            {
                // Playback Reporting names episodes "Series - s01e02 - Title".
                seriesName = name[..name.IndexOf(" - ", StringComparison.Ordinal)];
            }

            meta = new ItemMeta(
                name,
                kind,
                isEpisode ? (e.SeriesId is Guid sid && sid != Guid.Empty ? sid.ToString("N") : "name:" + (seriesName ?? name)) : null,
                isEpisode ? seriesName ?? "Unknown show" : null,
                Array.Empty<string>(),
                null,
                null,
                null,
                0,
                false,
                Array.Empty<string>(),
                null,
                null);
        }

        cache[e.ItemId] = meta;
        return meta;
    }

    private static string? EpisodeLabel(int? season, int? episode)
        => season is null && episode is null ? null
            : string.Create(CultureInfo.InvariantCulture, $"S{season ?? 1}E{episode ?? 0}");

    private WrappedStats Build(int year, List<PlayEvent> events, IReadOnlyList<User> users, bool includeUserBreakdown, bool includeDevices)
    {
        var meta = new Dictionary<Guid, ItemMeta>();
        var cfg = Config;
        var minRatio = Math.Clamp(cfg.MinPlayPercent, 0, 100) / 100.0;
        var enableCap = cfg.EnableDurationCap;

        var s = new WrappedStats
        {
            Year = year,
            GeneratedAt = DateTime.UtcNow,
        };

        events.Sort((a, b) => a.DateUtc.CompareTo(b.DateUtc));

        // Track (UserId, ItemId, LocalDay) pairs that already have a real timed play (> 0s)
        // so 0-second failed-start glitches on the same day aren't inflated to full runtime.
        var daysWithTimedPlay = new HashSet<(Guid UserId, Guid ItemId, string Day)>();
        foreach (var e in events)
        {
            if (e.Seconds > 0)
            {
                daysWithTimedPlay.Add((e.UserId, e.ItemId, Day(e.DateUtc.ToLocalTime())));
            }
        }

        var backfilledZeroDays = new HashSet<(Guid UserId, Guid ItemId, string Day)>();
        var videoEvents = new List<(PlayEvent Event, double Seconds, ItemMeta Meta)>();
        var audioEvents = new List<(PlayEvent Event, double Seconds, ItemMeta Meta)>();

        foreach (var e in events)
        {
            var m = Resolve(e, meta);
            double seconds = e.Seconds;

            if (seconds < 0)
            {
                // Truly missing (NULL) duration: look up runtime from matching library item; otherwise skip.
                if (!m.MatchedLibraryItem || m.RuntimeSeconds <= 0)
                {
                    continue;
                }

                seconds = m.RuntimeSeconds;
            }
            else if (seconds == 0)
            {
                // Zero duration: only backfill once per (user, item, day) if there is no timed play for it that day.
                var key = (e.UserId, e.ItemId, Day(e.DateUtc.ToLocalTime()));
                if (!m.MatchedLibraryItem || m.RuntimeSeconds <= 0 || daysWithTimedPlay.Contains(key) || !backfilledZeroDays.Add(key))
                {
                    continue;
                }

                seconds = m.RuntimeSeconds;
            }
            else if (m.RuntimeSeconds > 0)
            {
                // Skip plays shorter than the configured minimum percentage of the item's runtime.
                if (minRatio > 0 && seconds < m.RuntimeSeconds * minRatio)
                {
                    continue;
                }

                // Cap absurdly long playback reporting durations when enabled.
                if (enableCap)
                {
                    var maxSeconds = m.RuntimeSeconds * CapMultiplier(m.RuntimeSeconds / 3600.0);
                    seconds = Math.Min(seconds, maxSeconds);
                }
            }

            if (m.IsAudio)
            {
                audioEvents.Add((e, seconds, m));
            }
            else
            {
                videoEvents.Add((e, seconds, m));
            }
        }

        if (audioEvents.Count > 0)
        {
            s.Audio = BuildAudio(audioEvents);
        }

        if (videoEvents.Count == 0)
        {
            if (includeUserBreakdown)
            {
                s.Users = users.Select(u => new UserTotal { Id = u.Id.ToString("N"), Name = u.Username }).ToList();
            }

            return s;
        }

        double total = 0;
        var months = new double[12];
        var weekdays = new double[7];
        var hours = new double[24];
        var days = new Dictionary<string, (double Seconds, int Plays, List<(PlayEvent Event, double Seconds, ItemMeta Meta)> Events)>();
        var movies = new Dictionary<Guid, (double Seconds, int Plays)>();
        var shows = new Dictionary<string, (double Seconds, HashSet<Guid> Episodes, ItemMeta Meta)>();
        var genres = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
        var devices = new Dictionary<string, (double Seconds, int Plays)>(StringComparer.OrdinalIgnoreCase);
        var episodeIds = new HashSet<Guid>();

        foreach (var entry in videoEvents)
        {
            var (e, seconds, m) = entry;
            var local = e.DateUtc.ToLocalTime();
            total += seconds;
            months[local.Month - 1] += seconds;
            weekdays[(int)local.DayOfWeek] += seconds;
            hours[local.Hour] += seconds;

            var dayKey = Day(local);
            days.TryGetValue(dayKey, out var day);
            day.Events ??= new List<(PlayEvent, double, ItemMeta)>();
            day.Events.Add(entry);
            days[dayKey] = (day.Seconds + seconds, day.Plays + 1, day.Events);

            if (includeDevices)
            {
                var devName = !string.IsNullOrWhiteSpace(e.DeviceName) ? e.DeviceName.Trim()
                    : (!string.IsNullOrWhiteSpace(e.ClientName) ? e.ClientName.Trim() : null);
                if (devName is not null)
                {
                    devices.TryGetValue(devName, out var dv);
                    devices[devName] = (dv.Seconds + seconds, dv.Plays + 1);
                }
            }

            if (m.IsMovie)
            {
                movies.TryGetValue(e.ItemId, out var mv);
                movies[e.ItemId] = (mv.Seconds + seconds, mv.Plays + 1);
            }
            else
            {
                episodeIds.Add(e.ItemId);
                var sk = m.ShowKey!;
                if (!shows.TryGetValue(sk, out var sh))
                {
                    sh = (0, new HashSet<Guid>(), m);
                }

                sh.Episodes.Add(e.ItemId);
                shows[sk] = (sh.Seconds + seconds, sh.Episodes, sh.Meta.ImageId is null && m.ImageId is not null ? m : sh.Meta);
            }

            if (m.Genres.Length > 0)
            {
                var share = seconds / m.Genres.Length;
                foreach (var g in m.Genres)
                {
                    genres[g] = genres.GetValueOrDefault(g) + share;
                }
            }
        }

        s.Totals = new Totals
        {
            Minutes = Minutes(total),
            Plays = videoEvents.Count,
            Movies = movies.Count,
            Episodes = episodeIds.Count,
            Shows = shows.Count,
            Titles = movies.Count + shows.Count,
            DaysWatched = days.Count,
            Viewers = videoEvents.Select(x => x.Event.UserId).Distinct().Count()
        };

        s.TopMovies = movies
            .OrderByDescending(kv => kv.Value.Seconds).ThenByDescending(kv => kv.Value.Plays)
            .Take(5)
            .Select(kv =>
            {
                var m = meta[kv.Key];
                return new TitleStat { Id = kv.Key.ToString("N"), Name = m.Name, Year = m.Year, Minutes = Minutes(kv.Value.Seconds), Plays = kv.Value.Plays, ImageId = m.ImageId };
            }).ToList();

        s.TopShows = shows
            .OrderByDescending(kv => kv.Value.Seconds).ThenByDescending(kv => kv.Value.Episodes.Count)
            .Take(5)
            .Select(kv => new TitleStat
            {
                Id = kv.Key,
                Name = kv.Value.Meta.SeriesName ?? "Unknown show",
                Year = kv.Value.Meta.Year,
                Minutes = Minutes(kv.Value.Seconds),
                Episodes = kv.Value.Episodes.Count,
                ImageId = kv.Value.Meta.ImageId
            }).ToList();

        var genreTotal = genres.Values.Sum();
        s.TopGenres = genres
            .OrderByDescending(kv => kv.Value)
            .Take(5)
            .Select(kv => new GenreStat { Name = kv.Key, Minutes = Minutes(kv.Value), Share = genreTotal > 0 ? Math.Round(kv.Value / genreTotal, 4) : 0 })
            .ToList();

        if (includeDevices && devices.Count > 0)
        {
            var devTotal = devices.Values.Sum(v => v.Seconds);
            s.Devices = devices
                .OrderByDescending(kv => kv.Value.Seconds).ThenByDescending(kv => kv.Value.Plays)
                .Take(5)
                .Select(kv => new DeviceStat
                {
                    Name = kv.Key,
                    Minutes = Minutes(kv.Value.Seconds),
                    Plays = kv.Value.Plays,
                    Share = devTotal > 0 ? Math.Round(kv.Value.Seconds / devTotal, 4) : 0
                })
                .ToList();
        }

        s.Months = months.Select(Minutes).ToArray();
        s.Weekdays = weekdays.Select(Minutes).ToArray();
        s.Hours = hours.Select(Minutes).ToArray();
        var bm = Array.IndexOf(months, months.Max());
        s.BusiestMonth = new MonthStat { Month = bm + 1, Minutes = Minutes(months[bm]) };

        var binge = days.OrderByDescending(kv => kv.Value.Seconds).ThenBy(kv => kv.Key, StringComparer.Ordinal).First();
        s.BingeDay = new DayStat
        {
            Date = binge.Key,
            Minutes = Minutes(binge.Value.Seconds),
            Plays = binge.Value.Plays,
            Titles = binge.Value.Events
                .GroupBy(x => x.Meta.IsMovie ? x.Event.ItemId.ToString("N") : x.Meta.ShowKey!)
                .Select(g =>
                {
                    var m = g.First().Meta;
                    return new TitleStat
                    {
                        Id = g.Key,
                        Name = m.IsMovie ? m.Name : m.SeriesName ?? m.Name,
                        Minutes = Minutes(g.Sum(x => x.Seconds)),
                        Plays = g.Count(),
                        Episodes = m.IsMovie ? 0 : g.Select(x => x.Event.ItemId).Distinct().Count(),
                        ImageId = m.ImageId
                    };
                })
                .OrderByDescending(t => t.Minutes)
                .Take(3)
                .ToList()
        };

        var sortedDays = days.Keys.Select(k => DateTime.ParseExact(k, "yyyy-MM-dd", CultureInfo.InvariantCulture)).OrderBy(d => d).ToList();
        int best = 1, run = 1;
        DateTime bestStart = sortedDays[0], runStart = sortedDays[0], bestEnd = sortedDays[0];
        for (int i = 1; i < sortedDays.Count; i++)
        {
            if ((sortedDays[i] - sortedDays[i - 1]).TotalDays == 1)
            {
                run++;
            }
            else
            {
                run = 1;
                runStart = sortedDays[i];
            }

            if (run > best)
            {
                best = run;
                bestStart = runStart;
                bestEnd = sortedDays[i];
            }
        }

        s.Totals.LongestStreakDays = best;
        s.Totals.StreakStart = Day(bestStart);
        s.Totals.StreakEnd = Day(bestEnd);

        s.First = Moment(videoEvents[0].Event, videoEvents[0].Meta);
        s.Last = Moment(videoEvents[^1].Event, videoEvents[^1].Meta);

        if (includeUserBreakdown)
        {
            s.Users = users.Select(u =>
            {
                var mine = videoEvents.Where(x => x.Event.UserId == u.Id).ToList();
                var top = mine
                    .GroupBy(x => x.Meta.IsMovie ? x.Event.ItemId.ToString("N") : x.Meta.ShowKey!)
                    .OrderByDescending(g => g.Sum(x => x.Seconds))
                    .FirstOrDefault();
                var topMeta = top?.First().Meta;
                return new UserTotal
                {
                    Id = u.Id.ToString("N"),
                    Name = u.Username,
                    Minutes = Minutes(mine.Sum(x => x.Seconds)),
                    Titles = mine.Select(x => x.Meta.IsMovie ? x.Event.ItemId.ToString("N") : x.Meta.ShowKey!).Distinct().Count(),
                    TopTitle = topMeta is null ? null : (topMeta.IsMovie ? topMeta.Name : topMeta.SeriesName),
                    TopImageId = topMeta?.ImageId,
                    HasImage = u.ProfileImage is not null
                };
            }).OrderByDescending(t => t.Minutes).ToList();
        }

        return s;
    }

    private static AudioStats BuildAudio(List<(PlayEvent Event, double Seconds, ItemMeta Meta)> audioEvents)
    {
        double total = 0;
        var tracks = new Dictionary<Guid, (double Seconds, int Plays, ItemMeta Meta)>();
        var artists = new Dictionary<string, (double Seconds, int Plays, string? ImageId)>(StringComparer.OrdinalIgnoreCase);
        var albums = new Dictionary<string, (double Seconds, int Plays, string Name, int? Year, string? ImageId)>(StringComparer.OrdinalIgnoreCase);

        foreach (var (e, seconds, m) in audioEvents)
        {
            total += seconds;
            tracks.TryGetValue(e.ItemId, out var tr);
            tracks[e.ItemId] = (tr.Seconds + seconds, tr.Plays + 1, tr.Meta ?? m);

            if (m.Artists.Length > 0)
            {
                var share = seconds / m.Artists.Length;
                foreach (var name in m.Artists)
                {
                    artists.TryGetValue(name, out var ar);
                    artists[name] = (ar.Seconds + share, ar.Plays + 1, ar.ImageId ?? m.ImageId);
                }
            }

            if (!string.IsNullOrWhiteSpace(m.AlbumKey) && !string.IsNullOrWhiteSpace(m.AlbumName))
            {
                albums.TryGetValue(m.AlbumKey, out var al);
                albums[m.AlbumKey] = (al.Seconds + seconds, al.Plays + 1, al.Name ?? m.AlbumName, al.Year ?? m.Year, al.ImageId ?? m.ImageId);
            }
        }

        return new AudioStats
        {
            Minutes = Minutes(total),
            Plays = audioEvents.Count,
            Tracks = tracks.Count,
            TopTracks = tracks
                .OrderByDescending(kv => kv.Value.Seconds).ThenByDescending(kv => kv.Value.Plays)
                .Take(5)
                .Select(kv => new TitleStat
                {
                    Id = kv.Key.ToString("N"),
                    Name = kv.Value.Meta.Name,
                    Year = kv.Value.Meta.Year,
                    Minutes = Minutes(kv.Value.Seconds),
                    Plays = kv.Value.Plays,
                    ImageId = kv.Value.Meta.ImageId
                }).ToList(),
            TopArtists = artists
                .OrderByDescending(kv => kv.Value.Seconds).ThenByDescending(kv => kv.Value.Plays)
                .Take(5)
                .Select(kv => new TitleStat
                {
                    Id = "artist:" + kv.Key,
                    Name = kv.Key,
                    Minutes = Minutes(kv.Value.Seconds),
                    Plays = kv.Value.Plays,
                    ImageId = kv.Value.ImageId
                }).ToList(),
            TopAlbums = albums
                .OrderByDescending(kv => kv.Value.Seconds).ThenByDescending(kv => kv.Value.Plays)
                .Take(5)
                .Select(kv => new TitleStat
                {
                    Id = kv.Key,
                    Name = kv.Value.Name,
                    Year = kv.Value.Year,
                    Minutes = Minutes(kv.Value.Seconds),
                    Plays = kv.Value.Plays,
                    ImageId = kv.Value.ImageId
                }).ToList()
        };
    }

    private static PlayMoment Moment(PlayEvent e, ItemMeta m)
    {
        return new PlayMoment
        {
            Name = m.IsMovie ? m.Name : (m.SeriesName ?? m.Name),
            SeriesName = m.SeriesName,
            EpisodeLabel = m.IsMovie ? null : (m.EpisodeLabel is null ? m.Name : m.EpisodeLabel + " · " + m.Name),
            Kind = m.IsMovie ? "Movie" : "Episode",
            Date = Day(e.DateUtc.ToLocalTime()),
            ImageId = m.ImageId
        };
    }

    private sealed record ItemMeta(
        string Name,
        string Kind,
        string? ShowKey,
        string? SeriesName,
        string[] Genres,
        int? Year,
        string? ImageId,
        string? EpisodeLabel,
        double RuntimeSeconds,
        bool MatchedLibraryItem,
        string[] Artists,
        string? AlbumKey,
        string? AlbumName)
    {
        public bool IsMovie => string.Equals(Kind, "Movie", StringComparison.OrdinalIgnoreCase);

        public bool IsAudio => string.Equals(Kind, "Audio", StringComparison.OrdinalIgnoreCase);
    }
}
