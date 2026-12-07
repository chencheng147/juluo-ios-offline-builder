import sys
import os,shutil,json,zipfile
from test_resource_apk import ResourceApkTests
class ResourceIntegrationTests(ResourceApkTests):
 def setUp(self):
  self.base=os.environ.get('ANDROID_BASE_APK')
  self.resources=os.environ.get('ANDROID_APP_RESOURCES')
  self.source=os.environ.get('ANDROID_SOURCE_ROOT')
  if not all([self.base,self.resources,self.source]):self.skipTest('real base APK/source/resources not provided')
  import pathlib
  self.base_version=json.loads((pathlib.Path(__file__).resolve().parents[1]/'base-runtime.json').read_text(encoding='utf-8-sig'))['baseVersionCode']
 def test_native_change_requires_full_build(self):
  import tempfile,subprocess,pathlib
  folder=tempfile.TemporaryDirectory();self.addCleanup(folder.cleanup);root=pathlib.Path(folder.name)
  baseline=json.loads((pathlib.Path(__file__).resolve().parents[1]/'base-runtime.json').read_text(encoding='utf-8-sig'))
  for name in ['apps/mobile/src/manifest.json',*baseline['nativeFiles']]:
   target=root/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(pathlib.Path(self.source)/name,target)
  m=root/'apps/mobile/src/manifest.json';content=json.loads(m.read_text(encoding='utf-8-sig'));content['app-plus']['modules']['Camera']={};m.write_text(json.dumps(content),encoding='utf-8')
  result=subprocess.run([sys.executable,str(__import__('test_resource_apk').SCRIPT),'stage','--base',self.base,'--source',str(root),'--resources',self.resources,'--build',str(self.base_version+1),'--output',str(root/'out.apk')],capture_output=True,text=True)
  self.assertEqual(result.returncode,2);self.assertIn('NATIVE_CONTRACT_CHANGED',result.stderr);self.assertFalse((root/'out.apk').exists())
 def test_staged_apk_preserves_native_shell_and_detects_tampering(self):
  import tempfile,subprocess,pathlib
  from test_resource_apk import SCRIPT
  folder=tempfile.TemporaryDirectory();self.addCleanup(folder.cleanup);output=pathlib.Path(folder.name)/'out.apk'
  common=['--base',self.base,'--source',self.source,'--resources',self.resources,'--build',str(self.base_version+1),'--output',str(output)]
  result=subprocess.run([sys.executable,str(SCRIPT),'stage',*common],capture_output=True,text=True)
  self.assertEqual(result.returncode,0,result.stderr)
  result=subprocess.run([sys.executable,str(SCRIPT),'verify',*common],capture_output=True,text=True)
  self.assertEqual(result.returncode,0,result.stderr)
  self.assertGreater(json.loads(result.stdout)['nativeEntriesUnchanged'],700)
  altered=output.with_name('altered.apk')
  with zipfile.ZipFile(output) as original,zipfile.ZipFile(altered,'w') as target:
   for entry in original.infolist():target.writestr(entry,b'invalid dex' if entry.filename=='classes.dex' else original.read(entry.filename))
  result=subprocess.run([sys.executable,str(SCRIPT),'verify',*common[:-1],str(altered)],capture_output=True,text=True)
  self.assertEqual(result.returncode,2);self.assertIn('NATIVE_CONTENT_CHANGED',result.stderr)
 def test_changed_base_is_rejected(self):
  import tempfile,subprocess,pathlib
  from test_resource_apk import SCRIPT
  folder=tempfile.TemporaryDirectory();self.addCleanup(folder.cleanup);root=pathlib.Path(folder.name)
  base=root/'base.apk';shutil.copyfile(self.base,base)
  with base.open('ab') as target:target.write(b'tamper')
  result=subprocess.run([sys.executable,str(SCRIPT),'stage','--base',str(base),'--source',self.source,'--resources',self.resources,'--build',str(self.base_version+1),'--output',str(root/'out.apk')],capture_output=True,text=True)
  self.assertEqual(result.returncode,2);self.assertIn('BASE_APK_INVALID',result.stderr)
 def test_stale_build_number_is_rejected(self):
  import tempfile,subprocess,pathlib
  from test_resource_apk import SCRIPT
  folder=tempfile.TemporaryDirectory();self.addCleanup(folder.cleanup);root=pathlib.Path(folder.name)
  result=subprocess.run([sys.executable,str(SCRIPT),'stage','--base',self.base,'--source',self.source,'--resources',self.resources,'--build',str(self.base_version),'--output',str(root/'out.apk')],capture_output=True,text=True)
  self.assertEqual(result.returncode,2);self.assertIn('BUILD_NUMBER_MUST_INCREASE',result.stderr)
