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
/// using PluginInterface.RegisterPage / RemovePage via reflection.
/// </summary>
public sealed class PluginPagesIntegration : IHostedService
{
    private const string PageId = "wrapped";
    private const string PluginPagesAssemblyName = "Jellyfin.Plugin.PluginPages";
    private const string PluginInterfaceTypeName = "Jellyfin.Plugin.PluginPages.PluginInterface";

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
    public Task StopAsync(CancellationToken cancellationToken)
    {
        TryRemovePage();
        return Task.CompletedTask;
    }

    /// <summary>Registers or removes Wrapped with Plugin Pages (v3+) based on the current configuration.</summary>
    public void SyncRegistration()
    {
        if (Config.EnablePluginPages)
        {
            TryRegisterPage();
        }
        else
        {
            TryRemovePage();
        }
    }

    private Type? FindPluginInterfaceType()
    {
        var ppAssembly = AssemblyLoadContext.All
            .SelectMany(alc => alc.Assemblies)
            .FirstOrDefault(a => string.Equals(a.GetName().Name, PluginPagesAssemblyName, StringComparison.OrdinalIgnoreCase));

        if (ppAssembly is null)
        {
            _logger.LogDebug("Jellyfin.Plugin.PluginPages is not installed; skipping Plugin Pages registration.");
            return null;
        }

        var interfaceType = ppAssembly.GetType(PluginInterfaceTypeName);
        if (interfaceType is null)
        {
            _logger.LogWarning("Found {Assembly} but could not locate {Type}. Ensure Plugin Pages v3.0.0.0+ is installed.", PluginPagesAssemblyName, PluginInterfaceTypeName);
            return null;
        }

        return interfaceType;
    }

    private void TryRegisterPage()
    {
        try
        {
            var interfaceType = FindPluginInterfaceType();
            if (interfaceType is null)
            {
                return;
            }

            var registerMethod = interfaceType.GetMethod("RegisterPage", BindingFlags.Public | BindingFlags.Static);
            if (registerMethod is null)
            {
                _logger.LogWarning("PluginInterface.RegisterPage was not found on {Type}.", PluginInterfaceTypeName);
                return;
            }

            var paramType = registerMethod.GetParameters().FirstOrDefault()?.ParameterType;
            if (paramType is null)
            {
                return;
            }

            // Plugin Pages v3+ payload schema
            var payloadJson = JsonSerializer.Serialize(new
            {
                id = PageId,
                url = "/Wrapped/PluginPage",
                displayText = "Wrapped",
                icon = "auto_awesome"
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
                _logger.LogWarning("Could not build Plugin Pages payload for parameter type {Type}.", paramType.FullName);
                return;
            }

            registerMethod.Invoke(null, new[] { arg });
            _logger.LogInformation("Registered Wrapped with Jellyfin Plugin Pages (v3+).");
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Wrapped could not register with Jellyfin Plugin Pages.");
        }
    }

    private void TryRemovePage()
    {
        try
        {
            var interfaceType = FindPluginInterfaceType();
            if (interfaceType is null)
            {
                return;
            }

            var removeMethod = interfaceType.GetMethod("RemovePage", BindingFlags.Public | BindingFlags.Static);
            if (removeMethod is not null)
            {
                removeMethod.Invoke(null, new object[] { PageId });
                _logger.LogInformation("Removed Wrapped from Jellyfin Plugin Pages.");
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Wrapped could not unregister from Jellyfin Plugin Pages.");
        }
    }
}
