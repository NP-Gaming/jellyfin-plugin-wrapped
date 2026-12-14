#!/usr/bin/env bash
# Builds the plugin for Jellyfin 12.x (net10.0) and 10.11 (net9.0) inside the official .NET SDK image.
# Output: artifacts/wrapped_<abi>_<version>.zip, artifacts/<tfm>/Jellyfin.Plugin.Wrapped.dll,
# and the zip checksums written into manifest.json.
set -euo pipefail
cd "$(dirname "$0")/.."
SDK_IMAGE="${SDK_IMAGE:-mcr.microsoft.com/dotnet/sdk:10.0}"
VERSION="${VERSION:-1.1.0.0}"
mkdir -p artifacts
docker run --rm -e DOTNET_CLI_TELEMETRY_OPTOUT=1 -e DOTNET_NOLOGO=1 -e NUGET_PACKAGES=/nuget \
  -v "$PWD":/src -w /src -v jfw-nuget:/nuget "$SDK_IMAGE" sh -c "
  trap 'chown -R $(id -u):$(id -g) /src/artifacts /src/Jellyfin.Plugin.Wrapped/bin /src/Jellyfin.Plugin.Wrapped/obj 2>/dev/null' EXIT
  set -e
  for tfm in net10.0 net9.0; do
    dotnet publish Jellyfin.Plugin.Wrapped/Jellyfin.Plugin.Wrapped.csproj -c Release -f \$tfm \
      -p:Version=$VERSION -p:AssemblyVersion=$VERSION -p:FileVersion=$VERSION \
      -o artifacts/\$tfm -v minimal
  done
"
# Release zips (dll + meta.json) and their md5 sums, written into manifest.json.
python3 - "$VERSION" <<'PY'
import hashlib, json, sys, zipfile, datetime
version = sys.argv[1]
build = {}
for line in open('build.yaml'):
    if ':' in line and not line.startswith(' '):
        k, v = line.split(':', 1)
        build[k.strip()] = v.strip().strip('"')
manifest = json.load(open('manifest.json'))
entry = manifest[0]
stamp = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
for tfm, abi in (('net10.0', '12.0.0.0'), ('net9.0', '10.11.0.0')):
    meta = {
        'category': entry['category'], 'changelog': '', 'description': entry['description'],
        'guid': entry['guid'], 'name': entry['name'], 'overview': entry['overview'],
        'owner': entry['owner'], 'targetAbi': abi, 'timestamp': stamp, 'version': version,
        'status': 'Active', 'autoUpdate': True, 'imagePath': '', 'assemblies': []
    }
    json.dump(meta, open(f'artifacts/{tfm}/meta.json', 'w'), indent=2)
    name = f'artifacts/wrapped_{abi}_{version}.zip'
    with zipfile.ZipFile(name, 'w', zipfile.ZIP_DEFLATED) as z:
        for f in ('Jellyfin.Plugin.Wrapped.dll', 'meta.json'):
            info = zipfile.ZipInfo(f, date_time=(2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(info, open(f'artifacts/{tfm}/{f}', 'rb').read())
    md5 = hashlib.md5(open(name, 'rb').read()).hexdigest()
    for v in entry['versions']:
        if v['targetAbi'] == abi and v['version'] == version:
            v['checksum'] = md5
            v['timestamp'] = stamp
    print(f'{name}  md5 {md5}')
json.dump(manifest, open('manifest.json', 'w'), indent=2)
open('manifest.json', 'a').write('\n')
PY
