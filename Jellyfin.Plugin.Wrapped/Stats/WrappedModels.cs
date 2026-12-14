using System;
using System.Collections.Generic;

namespace Jellyfin.Plugin.Wrapped.Stats;

#pragma warning disable SA1402, CS1591 // Small DTOs live together.

public sealed class WrappedStats
{
    public int Year { get; set; }

    /// <summary>Gets or sets "user" or "server".</summary>
    public string Scope { get; set; } = "user";

    public string? UserId { get; set; }

    public string? UserName { get; set; }

    public string ServerName { get; set; } = string.Empty;

    public DateTime GeneratedAt { get; set; }

    /// <summary>Gets or sets where the numbers came from: playbackReporting, recorder, userdata.</summary>
    public List<string> Sources { get; set; } = new();

    /// <summary>Gets or sets a value indicating whether some numbers are estimated from "last played" dates.</summary>
    public bool Estimated { get; set; }

    public Totals Totals { get; set; } = new();

    public List<TitleStat> TopMovies { get; set; } = new();

    public List<TitleStat> TopShows { get; set; } = new();

    public List<GenreStat> TopGenres { get; set; } = new();

    /// <summary>Gets or sets minutes watched per month, January first.</summary>
    public int[] Months { get; set; } = new int[12];

    /// <summary>Gets or sets minutes watched per weekday, Sunday first.</summary>
    public int[] Weekdays { get; set; } = new int[7];

    /// <summary>Gets or sets minutes watched per hour of day, 0 (midnight) to 23 (11 PM).</summary>
    public int[] Hours { get; set; } = new int[24];

    public MonthStat? BusiestMonth { get; set; }

    public DayStat? BingeDay { get; set; }

    public PlayMoment? First { get; set; }

    public PlayMoment? Last { get; set; }

    public AudioStats? Audio { get; set; }

    public List<DeviceStat> Devices { get; set; } = new();

    public YearComparison? PreviousYear { get; set; }

    public List<UserTotal> Users { get; set; } = new();
}

public sealed class Totals
{
    public int Minutes { get; set; }

    public int Plays { get; set; }

    public int Movies { get; set; }

    public int Episodes { get; set; }

    public int Shows { get; set; }

    public int Titles { get; set; }

    public int DaysWatched { get; set; }

    public int LongestStreakDays { get; set; }

    public string? StreakStart { get; set; }

    public string? StreakEnd { get; set; }

    public int Viewers { get; set; }
}

public sealed class TitleStat
{
    public string Id { get; set; } = string.Empty;

    public string Name { get; set; } = string.Empty;

    public int? Year { get; set; }

    public int Minutes { get; set; }

    public int Plays { get; set; }

    public int Episodes { get; set; }

    /// <summary>Gets or sets the item id whose Primary image is the poster, or null.</summary>
    public string? ImageId { get; set; }
}

public sealed class GenreStat
{
    public string Name { get; set; } = string.Empty;

    public int Minutes { get; set; }

    /// <summary>Gets or sets the share of all genre time, 0 to 1.</summary>
    public double Share { get; set; }
}

public sealed class DeviceStat
{
    public string Name { get; set; } = string.Empty;

    public int Minutes { get; set; }

    public int Plays { get; set; }

    /// <summary>Gets or sets the share of all device time, 0 to 1.</summary>
    public double Share { get; set; }
}

public sealed class YearComparison
{
    public int Year { get; set; }

    public int Minutes { get; set; }

    public int DeltaMinutes { get; set; }

    public int PercentChange { get; set; }
}

public sealed class MonthStat
{
    /// <summary>Gets or sets the month, 1 to 12.</summary>
    public int Month { get; set; }

    public int Minutes { get; set; }
}

public sealed class DayStat
{
    public string Date { get; set; } = string.Empty;

    public int Minutes { get; set; }

    public int Plays { get; set; }

    public List<TitleStat> Titles { get; set; } = new();
}

public sealed class PlayMoment
{
    public string Name { get; set; } = string.Empty;

    public string? SeriesName { get; set; }

    public string? EpisodeLabel { get; set; }

    public string Kind { get; set; } = string.Empty;

    public string Date { get; set; } = string.Empty;

    public string? ImageId { get; set; }
}

public sealed class AudioStats
{
    public int Minutes { get; set; }

    public int Plays { get; set; }

    public int Tracks { get; set; }

    public List<TitleStat> TopTracks { get; set; } = new();

    public List<TitleStat> TopArtists { get; set; } = new();

    public List<TitleStat> TopAlbums { get; set; } = new();
}

public sealed class UserTotal
{
    public string Id { get; set; } = string.Empty;

    public string Name { get; set; } = string.Empty;

    public int Minutes { get; set; }

    public int Titles { get; set; }

    public string? TopTitle { get; set; }

    public string? TopImageId { get; set; }

    public bool HasImage { get; set; }
}

public sealed class MeInfo
{
    public string UserId { get; set; } = string.Empty;

    public string UserName { get; set; } = string.Empty;

    public bool IsAdmin { get; set; }

    public bool CanSeeServer { get; set; }

    public bool ShowCardFooter { get; set; }

    public string ServerName { get; set; } = string.Empty;

    public int CurrentYear { get; set; }

    public List<int> Years { get; set; } = new();

    public List<UserTotal> Users { get; set; } = new();
}
