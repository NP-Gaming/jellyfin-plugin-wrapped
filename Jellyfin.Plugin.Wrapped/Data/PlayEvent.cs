using System;
using System.Text.Json.Serialization;

namespace Jellyfin.Plugin.Wrapped.Data;

/// <summary>
/// One stretch of playback by one user.
/// </summary>
public sealed class PlayEvent
{
    /// <summary>Gets or sets the user id.</summary>
    [JsonPropertyName("u")]
    public Guid UserId { get; set; }

    /// <summary>Gets or sets the item id.</summary>
    [JsonPropertyName("i")]
    public Guid ItemId { get; set; }

    /// <summary>Gets or sets when the playback ended, in UTC.</summary>
    [JsonPropertyName("t")]
    public DateTime DateUtc { get; set; }

    /// <summary>Gets or sets how many seconds were watched.</summary>
    [JsonPropertyName("s")]
    public double Seconds { get; set; }

    /// <summary>Gets or sets the item name at the time of playback (kept so stats survive a deleted item).</summary>
    [JsonPropertyName("n")]
    public string? Name { get; set; }

    /// <summary>Gets or sets the item kind ("Movie" or "Episode").</summary>
    [JsonPropertyName("k")]
    public string? Kind { get; set; }

    /// <summary>Gets or sets the series id for episodes.</summary>
    [JsonPropertyName("si")]
    public Guid? SeriesId { get; set; }

    /// <summary>Gets or sets the series name for episodes.</summary>
    [JsonPropertyName("sn")]
    public string? SeriesName { get; set; }

    /// <summary>Gets or sets where this event came from. Not stored.</summary>
    [JsonIgnore]
    public string Source { get; set; } = "recorder";
	
	public string? DeviceName { get; set; }

	public string? ClientName { get; set; }

	public string? PlaybackMethod { get; set; }
}
