using MediaBrowser.Model.Plugins;

namespace Jellyfin.Plugin.Wrapped.Configuration;

/// <summary>
/// Settings for Wrapped.
/// </summary>
public class PluginConfiguration : BasePluginConfiguration
{
    /// <summary>Gets or sets a value indicating whether the small "made with Wrapped" footer is drawn on share cards.</summary>
    public bool ShowCardFooter { get; set; } = true;

    /// <summary>Gets or sets a value indicating whether non admin users may see the server wide totals (no per user names).</summary>
    public bool AllowUsersToSeeServerTotals { get; set; }

    /// <summary>Gets or sets a value indicating whether the Playback Reporting plugin database is read when it exists.</summary>
    public bool UsePlaybackReporting { get; set; } = true;

    /// <summary>Gets or sets a value indicating whether Wrapped records its own play history from now on.</summary>
    public bool RecordPlayback { get; set; } = true;

    /// <summary>Gets or sets the minimum percentage of an item's runtime required to count a play (0-100).</summary>
    public int MinPlayPercent { get; set; } = 10;

    /// <summary>Gets or sets a value indicating whether absurdly long play durations are capped.</summary>
    public bool EnableDurationCap { get; set; } = true;

    /// <summary>Gets or sets a value indicating whether Wrapped registers itself in the Jellyfin Plugin Pages menu when installed.</summary>
    public bool EnablePluginPages { get; set; } = true;
}
