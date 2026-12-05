"""Repackage the pinned, signed Android shell without changing native code."""
import argparse
import hashlib
import json
import pathlib
import struct
import sys
import zipfile

BASELINE = pathlib.Path(__file__).resolve().parents[1] / 'base-runtime.json'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def base_archive(file, baseline):
    try:
        if digest(file.read_bytes()) != baseline['baseApkSha256']:
            raise ValueError()
        archive = zipfile.ZipFile(file)
        if len(archive.namelist()) != len(set(archive.namelist())):
            raise ValueError()
        return archive
    except (OSError, ValueError, zipfile.BadZipFile):
        raise ValueError('BASE_APK_INVALID') from None


def validate_contract(source, baseline):
    try:
        manifest = json.loads((source / 'apps/mobile/src/manifest.json').read_text(encoding='utf-8-sig'))
        manifest.pop('versionCode', None)
        if manifest != baseline['sourceManifest']:
            raise ValueError()
        plugin_root = source / 'apps/mobile/nativeplugins'
        actual = {p.relative_to(source).as_posix() for p in plugin_root.rglob('*') if p.is_file()}
        if actual != set(baseline['nativeFiles']):
            raise ValueError()
        for name, expected in baseline['nativeFiles'].items():
            file = source / name
            if file.is_symlink():
                raise ValueError()
            content = file.read_bytes()
            if expected['text']:
                content = content.replace(b'\r\n', b'\n')
            if digest(content) != expected['sha256']:
                raise ValueError()
    except (OSError, ValueError, KeyError):
        raise ValueError('NATIVE_CONTRACT_CHANGED: use a full native build') from None


def android_version_code(data, replacement=None):
    """Use the Android resource-map attribute ID; patch only its typed integer."""
    if len(data) < 8 or struct.unpack_from('<HHI', data) != (3, 8, len(data)):
        raise ValueError('ANDROID_MANIFEST_INVALID')
    offset, resource_ids, matches = 8, [], []
    while offset < len(data):
        if offset + 8 > len(data):
            raise ValueError('ANDROID_MANIFEST_INVALID')
        kind, header, size = struct.unpack_from('<HHI', data, offset)
        if header < 8 or size < header or offset + size > len(data):
            raise ValueError('ANDROID_MANIFEST_INVALID')
        if kind == 0x180:
            if (size - header) % 4:
                raise ValueError('ANDROID_MANIFEST_INVALID')
            resource_ids = list(struct.unpack_from('<' + 'I' * ((size-header)//4), data, offset+header))
        if kind == 0x102:
            if header != 16 or size < 36:
                raise ValueError('ANDROID_MANIFEST_INVALID')
            start, stride, count = struct.unpack_from('<HHH', data, offset+24)
            if stride != 20 or start < 20 or 16+start+stride*count > size:
                raise ValueError('ANDROID_MANIFEST_INVALID')
            for number in range(count):
                attr = offset + 16 + start + stride*number
                name = struct.unpack_from('<I', data, attr+4)[0]
                if name < len(resource_ids) and resource_ids[name] == 0x0101021b:
                    if struct.unpack_from('<HBB', data, attr+12) != (8, 0, 0x10):
                        raise ValueError('ANDROID_VERSION_CODE_TYPE_INVALID')
                    matches.append(attr+16)
        offset += size
    if len(matches) != 1:
        raise ValueError('ANDROID_VERSION_CODE_AMBIGUOUS')
    original = struct.unpack_from('<I', data, matches[0])[0]
    if replacement is None:
        return original
    patched = bytearray(data)
    struct.pack_into('<I', patched, matches[0], replacement)
    return bytes(patched)


def resources_for_build(resources, baseline, build):
    try:
        files = {}
        for file in resources.rglob('*'):
            if file.is_symlink():
                raise ValueError()
            if file.is_file():
                files[file.relative_to(resources).as_posix()] = file.read_bytes()
        manifest = json.loads(files['manifest.json'])
        if (manifest.get('id') != baseline['appId'] or manifest.get('name') != '聚落'
                or manifest.get('version', {}).get('name') != baseline['versionName']
                or manifest.get('plus', {}).get('uni-app', {}).get('compilerVersion') != baseline['runtimeVersion']
                or manifest.get('plus', {}).get('compatible', {}).get('ignoreVersion')):
            raise ValueError()
        service_config = files['app-config-service.js'].decode('utf-8')
        if '"compilerVersion":"5.34"' not in service_config:
            raise ValueError()
        proof = json.loads(files['release-features.json'])
        service = files['app-service.js']
        if (digest(service) != proof['serviceSha256']
                or proof['prototypes'] != {'nearby': False, 'im': False}
                or proof['mockSources'] != {'nearby': 0, 'im': 0, 'entry': 0}
                or b'https://api.code-console.cn' not in service):
            raise ValueError()
        if any(name.endswith(('.keystore', '.jks', '.p12', '.secret')) or 'signing.private' in name for name in files):
            raise ValueError()
        manifest['version']['code'] = str(build)
        files['manifest.json'] = json.dumps(manifest, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
        return files
    except (OSError, ValueError, KeyError, UnicodeError):
        raise ValueError('APP_RESOURCES_INVALID') from None


def signature_entry(name):
    upper = name.upper()
    return upper.startswith('META-INF/') and (upper.endswith(('.SF', '.RSA', '.DSA', '.EC')) or upper == 'META-INF/MANIFEST.MF')


def stage(args, baseline):
    archive = base_archive(args.base, baseline)
    try:
        if not baseline['baseVersionCode'] < args.build <= 2100000000:
            raise ValueError('BUILD_NUMBER_MUST_INCREASE')
        validate_contract(args.source, baseline)
        files = resources_for_build(args.resources, baseline, args.build)
        original = archive.read('AndroidManifest.xml')
        if android_version_code(original) != baseline['baseVersionCode']:
            raise ValueError('BASE_VERSION_CODE_INVALID')
        patched = android_version_code(original, args.build)
        prefix = 'assets/apps/' + baseline['appId'] + '/www/'
        if any(n.startswith('assets/apps/') and not n.startswith(prefix) and not n.endswith('/') for n in archive.namelist()):
            raise ValueError('UNEXPECTED_BASE_APP')
        args.output.parent.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(args.output, 'x') as output:
            for entry in archive.infolist():
                if entry.filename.startswith(prefix) or signature_entry(entry.filename):
                    continue
                output.writestr(entry, patched if entry.filename == 'AndroidManifest.xml' else archive.read(entry.filename))
            for name, content in sorted(files.items()):
                entry = zipfile.ZipInfo(prefix+name, date_time=(2026, 1, 1, 0, 0, 0))
                entry.compress_type = zipfile.ZIP_DEFLATED
                entry.external_attr = 0o100644 << 16
                output.writestr(entry, content)
        print(json.dumps({'staged': True, 'versionCode': args.build, 'resourceFiles': len(files), 'serviceSha256': digest(files['app-service.js'])}))
    finally:
        archive.close()


def verify(args, baseline):
    base = base_archive(args.base, baseline)
    try:
        validate_contract(args.source, baseline)
        files = resources_for_build(args.resources, baseline, args.build)
        prefix = 'assets/apps/' + baseline['appId'] + '/www/'
        with zipfile.ZipFile(args.output) as output:
            if len(output.namelist()) != len(set(output.namelist())):
                raise ValueError('DUPLICATE_APK_ENTRIES')
            immutable = {n for n in base.namelist() if not n.startswith(prefix) and not signature_entry(n)}
            actual = {n for n in output.namelist() if not n.startswith(prefix) and not signature_entry(n)}
            if actual != immutable:
                raise ValueError('NATIVE_ENTRIES_CHANGED')
            for name in immutable:
                expected = base.read(name)
                if name == 'AndroidManifest.xml':
                    expected = android_version_code(expected, args.build)
                if output.read(name) != expected:
                    raise ValueError('NATIVE_CONTENT_CHANGED')
            actual_resources = {n[len(prefix):] for n in output.namelist() if n.startswith(prefix) and not n.endswith('/')}
            if actual_resources != set(files):
                raise ValueError('RESOURCE_ENTRIES_CHANGED')
            if any(output.read(prefix+n) != content for n, content in files.items()):
                raise ValueError('RESOURCE_CONTENT_CHANGED')
        print(json.dumps({'verified': True, 'versionCode': args.build, 'sha256': digest(args.output.read_bytes()), 'nativeEntriesUnchanged': len(immutable), 'serviceSha256': digest(files['app-service.js'])}))
    finally:
        base.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', choices=['stage', 'verify'])
    for flag in ['base', 'source', 'resources', 'output']:
        parser.add_argument('--'+flag, required=True, type=pathlib.Path)
    parser.add_argument('--build', required=True, type=int)
    args = parser.parse_args()
    baseline = json.loads(BASELINE.read_text(encoding='utf-8-sig'))
    try:
        (stage if args.command == 'stage' else verify)(args, baseline)
    except (OSError, ValueError, KeyError, zipfile.BadZipFile, struct.error) as error:
        message = str(error) if isinstance(error, ValueError) else 'BUILD_INPUT_INVALID'
        print(message, file=sys.stderr)
        return 2
    return 0


if __name__ == '__main__':
    sys.exit(main())
