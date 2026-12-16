using Jellyfin.Plugin.Wrapped.Data;
using Jellyfin.Plugin.Wrapped.Stats;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Plugins;
using Microsoft.Extensions.DependencyInjection;

namespace Jellyfin.Plugin.Wrapped;

/// <summary>
/// Registers the Wrapped services with the server.
/// </summary>
public class PluginServiceRegistrator : IPluginServiceRegistrator
{
    /// <inheritdoc />
    public void RegisterServices(IServiceCollection serviceCollection, IServerApplicationHost applicationHost)
    {
        serviceCollection.AddSingleton<PlayHistoryStore>();
        serviceCollection.AddSingleton<PlaybackReportingReader>();
        serviceCollection.AddSingleton<WrappedStatsService>();
        serviceCollection.AddSingleton<PluginPagesIntegration>(sp =>
        {
            var integration = ActivatorUtilities.CreateInstance<PluginPagesIntegration>(sp);
            Plugin.PagesIntegration = integration;
            return integration;
        });
        serviceCollection.AddHostedService<PlaybackRecorder>();
        serviceCollection.AddHostedService(sp => sp.GetRequiredService<PluginPagesIntegration>());
    }
}
