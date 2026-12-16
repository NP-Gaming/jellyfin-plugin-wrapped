using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Jellyfin.Plugin.Wrapped.Api;

/// <summary>
/// Serves a lightweight HTML fragment for Jellyfin Plugin Pages (v3+),
/// embedding the full Wrapped web app in an iframe so all scripts and styles load cleanly.
/// </summary>
[ApiController]
[Route("Wrapped")]
public class WrappedPluginPageController : ControllerBase
{
    /// <summary>Returns an iframe wrapper for Plugin Pages.</summary>
    /// <returns>HTML fragment.</returns>
    [HttpGet("PluginPage")]
    [AllowAnonymous]
    [Produces("text/html")]
    public ContentResult GetPluginPage()
    {
        const string html =
            "<div style=\"width:100%;height:calc(100vh - 64px);margin:0;padding:12px;box-sizing:border-box;overflow:hidden;\">" +
            "<iframe src=\"/Wrapped/Web/\" title=\"Wrapped\" style=\"width:100%;height:100%;border:0;border-radius:16px;display:block;background:#0a0a0f;box-shadow:0 8px 32px rgba(0,0,0,0.45);\"></iframe>" +
            "</div>";

        return Content(html, "text/html");
    }
}
