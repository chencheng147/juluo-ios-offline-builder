"""Validate, update resources, align and sign using the original Android key."""
import argparse
import json
import os
import pathlib
import subprocess
import sys
import tempfile

HERE = pathlib.Path(__file__).resolve().parent


def run(command):
    result = subprocess.run(command, capture_output=True, timeout=180)
    if result.returncode:
        raise ValueError('ANDROID_TOOL_FAILED: ' + pathlib.Path(command[0]).name)
    return result.stdout.decode('utf-8', errors='replace')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ['base', 'source', 'resources', 'inputs', 'output']:
        parser.add_argument('--'+flag, required=True, type=pathlib.Path)
    parser.add_argument('--build', required=True, type=int)
    args = parser.parse_args()
    baseline = json.loads((HERE.parent/'base-runtime.json').read_text(encoding='utf-8-sig'))
    java = os.environ.get('JAVA', 'java')
    tools = pathlib.Path(os.environ['ANDROID_BUILD_TOOLS'])
    extension = '.exe' if os.name == 'nt' else ''
    signer = [java, '-jar', str(tools/'lib/apksigner.jar')]

    def verify_signature(apk):
        output = run(signer+['verify', '--verbose', '--print-certs', str(apk)])
        if (output.count('certificate SHA-256 digest:') != 1
                or 'certificate SHA-256 digest: '+baseline['certificateSha256'] not in output
                or 'Verified using v1 scheme (JAR signing): true' not in output
                or 'Verified using v2 scheme (APK Signature Scheme v2): true' not in output):
            raise ValueError('APK_SIGNATURE_INVALID')

    verify_signature(args.base)
    if args.output.exists():
        raise ValueError('OUTPUT_ALREADY_EXISTS')
    args.output.parent.mkdir(parents=True, exist_ok=True)
    config = json.loads((args.inputs/'signing.private.json').read_text(encoding='utf-8-sig'))
    if config.get('alias') != 'quanquan-release' or config.get('storeType') != 'JKS':
        raise ValueError('SIGNING_IDENTITY_INVALID')
    with tempfile.TemporaryDirectory(prefix='juluo-sign-', dir=args.output.parent) as folder:
        private = pathlib.Path(folder)
        os.chmod(private, 0o700)
        for field in ['storePassword', 'keyPassword']:
            value = config[field]
            if not isinstance(value, str) or not value or '\n' in value or '\r' in value:
                raise ValueError('SIGNING_PASSWORD_INVALID')
            file = private/field
            file.write_text(value, encoding='utf-8')
            os.chmod(file, 0o600)
        common = ['--base', str(args.base), '--source', str(args.source), '--resources', str(args.resources), '--build', str(args.build)]
        unsigned, aligned, signed = private/'unsigned.apk', private/'aligned.apk', private/'signed.apk'
        staged = json.loads(run([sys.executable, str(HERE/'resource-apk.py'), 'stage', *common, '--output', str(unsigned)]))
        run([str(tools/('zipalign'+extension)), '-P', '16', '-f', '4', str(unsigned), str(aligned)])
        run(signer+['sign', '--ks', str(args.inputs/'quanquan-release.keystore'), '--ks-key-alias', config['alias'],
                    '--ks-pass', 'file:'+str(private/'storePassword'), '--key-pass', 'file:'+str(private/'keyPassword'),
                    '--v1-signing-enabled', 'true', '--v2-signing-enabled', 'true', '--v4-signing-enabled', 'false',
                    '--out', str(signed), str(aligned)])
        verify_signature(signed)
        run([str(tools/('zipalign'+extension)), '-c', '-P', '16', '4', str(signed)])
        verified = json.loads(run([sys.executable, str(HERE/'resource-apk.py'), 'verify', *common, '--output', str(signed)]))
        badging = run([str(tools/('aapt2'+extension)), 'dump', 'badging', str(signed)])
        if ("name='com.quanquan.app'" not in badging or f"versionCode='{args.build}'" not in badging
                or "versionName='0.1.0'" not in badging or "application-label:'聚落'" not in badging
                or "native-code: 'arm64-v8a'" not in badging):
            raise ValueError('APK_IDENTITY_INVALID')
        signed.rename(args.output)
        proof = {**verified, 'certificateSha256': baseline['certificateSha256'], 'v1': True, 'v2': True,
                 'zipalign16k': True, 'baseApkSha256': baseline['baseApkSha256'], 'runtimeVersion': baseline['runtimeVersion'],
                 'buildMode': 'resource-resign', 'deviceValidation': 'not performed', 'resourceFiles': staged['resourceFiles']}
        args.output.with_suffix('.verification.json').write_text(json.dumps(proof, indent=2)+'\n', encoding='utf-8')
        print(json.dumps(proof))


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, KeyError, subprocess.TimeoutExpired) as error:
        print(str(error) if isinstance(error, ValueError) else 'ANDROID_BUILD_INPUT_OR_TOOL_INVALID', file=sys.stderr)
        sys.exit(2)
