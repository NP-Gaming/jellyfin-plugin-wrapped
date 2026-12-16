using System;
using System.Linq;
using System.Reflection;
using System.Runtime.Loader;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.Wrapped.Configuration;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.Wrapped.Data;

/// <summary>
/// Registers Wrapped with the Jellyfin Plugin Pages (v3+) plugin when installed,
/// so every user gets a Wrapped link in the sidebar / user menu without manual config.json edits.
/// </summary>
public sealed class PluginPagesIntegration : IHostedService
{
    private const string PageId = "129f5b55-3254-45f8-8004-ace44485df26";
    private const string PluginPagesAssemblyName = "Jellyfin.Plugin.PluginPages";
    private const string PluginPagesManagerTypeName = "Jellyfin.Plugin.PluginPages.Library.PluginPagesManager";

    private readonly ILogger<PluginPagesIntegration> _logger;

    /// <summary>Initializes a new instance of the <see cref="PluginPagesIntegration"/> class.</summary>
    /// <param name="logger">Logger.</param>
    public PluginPagesIntegration(ILogger<PluginPagesIntegration> logger)
    {
        _logger = logger;
    }

    private static PluginConfiguration Config => Plugin.Instance?.Configuration ?? new PluginConfiguration();

    /// <inheritdoc />
    public Task StartAsync(CancellationToken cancellationToken)
    {
        SyncRegistration();
        return Task.CompletedTask;
    }

    /// <inheritdoc />
    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;

    /// <summary>Registers or unregisters Wrapped with Plugin Pages based on the current configuration.</summary>
    public void SyncRegistration()
    {
        try
        {
            var ppAssembly = AssemblyLoadContext.All
                .SelectMany(alc => alc.Assemblies)
                .FirstOrDefault(a => string.Equals(a.GetName().Name, PluginPagesAssemblyName, StringComparison.OrdinalIgnoreCase));

            if (ppAssembly is null)
            {
                _logger.LogDebug("Jellyfin.Plugin.PluginPages is not installed; skipping Plugin Pages registration.");
                return;
            }

            var managerType = ppAssembly.GetType(PluginPagesManagerTypeName);
            if (managerType is null)
            {
                _logger.LogDebug("Could not locate {Type} in {Assembly}.", PluginPagesManagerTypeName, PluginPagesAssemblyName);
                return;
            }

            var instanceProp = managerType.GetProperty("Instance", BindingFlags.Public | BindingFlags.Static);
            var managerInstance = instanceProp?.GetValue(null);
            if (managerInstance is null)
            {
                _logger.LogDebug("PluginPagesManager.Instance is null; skipping registration.");
                return;
            }

            if (Config.EnablePluginPages)
            {
                var registerMethod = managerType.GetMethod("RegisterPluginPage", BindingFlags.Public | BindingFlags.Instance);
                if (registerMethod is null)
                {
                    _logger.LogWarning("RegisterPluginPage method was not found on PluginPagesManager.");
                    return;
                }

                var paramType = registerMethod.GetParameters().FirstOrDefault()?.ParameterType;
                if (paramType is null)
                {
                    _logger.LogWarning("RegisterPluginPage parameter type could not be determined.");
                    return;
                }

                var payloadJson = JsonSerializer.Serialize(new
                {
                    Id = PageId,
                    Name = "Wrapped",
                    DisplayText = "Wrapped",
                    Url = "/Wrapped/Web/",
                    Icon = "auto_awesome",
                    Version = 3
                });

                object? arg = null;
                var parseMethod = paramType.GetMethod("Parse", BindingFlags.Public | BindingFlags.Static, null, new[] { typeof(string) }, null);
                if (parseMethod is not null)
                {
                    arg = parseMethod.Invoke(null, new object[] { payloadJson });
                }
                else
                {
                    arg = JsonSerializer.Deserialize(payloadJson, paramType);
                }

                if (arg is null)
                {
                    _logger.LogWarning("Could not construct Plugin Pages registration payload for parameter type {Type}.", paramType.FullName);
                    return;
                }

                registerMethod.Invoke(managerInstance, new[] { arg });
                _logger.LogInformation("Registered Wrapped with Jellyfin Plugin Pages.");
            }
            else
            {
                var unregisterMethod = managerType.GetMethod("UnregisterPluginPage", BindingFlags.Public | BindingFlags.Instance);
                if (unregisterMethod is not null)
                {
                    unregisterMethod.Invoke(managerInstance, new object[] { PageId });
                    _logger.LogInformation("Unregistered Wrapped from Jellyfin Plugin Pages.");
                }
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Wrapped could not sync registration with Jellyfin Plugin Pages.");
        }
    }
}
