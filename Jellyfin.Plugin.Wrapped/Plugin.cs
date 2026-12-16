using System;
using System.Collections.Generic;
using System.Globalization;
using Jellyfin.Plugin.Wrapped.Configuration;
using Jellyfin.Plugin.Wrapped.Data;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Common.Plugins;
using MediaBrowser.Model.Plugins;
using MediaBrowser.Model.Serialization;

namespace Jellyfin.Plugin.Wrapped;

/// <summary>
/// Wrapped: a year in review for your Jellyfin server.
/// </summary>
public class Plugin : BasePlugin<PluginConfiguration>, IHasWebPages
{
    /// <summary>Plugin id. Never change it.</summary>
    public static readonly Guid PluginId = Guid.Parse("129f5b55-3254-45f8-8004-ace44485df26");

    /// <summary>Initializes a new instance of the <see cref="Plugin"/> class.</summary>
    /// <param name="applicationPaths">Application paths.</param>
    /// <param name="xmlSerializer">XML serializer.</param>
    public Plugin(IApplicationPaths applicationPaths, IXmlSerializer xmlSerializer)
        : base(applicationPaths, xmlSerializer)
    {
        Instance = this;
        ConfigurationChanged += (_, _) => PagesIntegration?.SyncRegistration();
    }

    /// <inheritdoc />
    public override string Name => "Wrapped";

    /// <inheritdoc />
    public override Guid Id => PluginId;

    /// <inheritdoc />
    public override string Description => "Your year on Jellyfin: hours watched, top movies and shows, binge days and shareable cards.";

    /// <summary>Gets the running instance.</summary>
    public static Plugin? Instance { get; private set; }

    /// <summary>Gets or sets the Plugin Pages integration helper.</summary>
    internal static PluginPagesIntegration? PagesIntegration { get; set; }

    /// <inheritdoc />
    public IEnumerable<PluginPageInfo> GetPages()
    {
        return new[]
        {
            new PluginPageInfo
            {
                Name = "Wrapped",
                DisplayName = "Wrapped",
                EmbeddedResourcePath = string.Format(CultureInfo.InvariantCulture, "{0}.Configuration.configPage.html", GetType().Namespace),
                EnableInMainMenu = true,
                MenuIcon = "auto_awesome"
            }
        };
    }
}
