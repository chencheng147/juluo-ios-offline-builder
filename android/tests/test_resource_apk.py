import sys
import pathlib,subprocess,tempfile,unittest
SCRIPT=pathlib.Path(__file__).resolve().parents[1]/'scripts'/'resource-apk.py'
class ResourceApkTests(unittest.TestCase):
 def test_missing_input_is_rejected_without_creating_output(self):
  folder=tempfile.TemporaryDirectory()
  self.addCleanup(folder.cleanup)
  d=folder.name
  result=subprocess.run([sys.executable,str(SCRIPT),'stage','--base',d+'/missing.apk','--source',d,'--resources',d,'--build','101','--output',d+'/out.apk'],capture_output=True,text=True)
  self.assertEqual(result.returncode,2)
  self.assertIn('BASE_APK_INVALID',result.stderr)
  self.assertFalse(pathlib.Path(d+'/out.apk').exists())
if __name__=='__main__':unittest.main()
