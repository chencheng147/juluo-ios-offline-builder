# Android 独立构建资产

2026-12-08现行基线更新为实际完整云包106（含Gallery），来源/原证书/模块见[106核验](../../.scratch/activity-images/evidence/android-native-106-20261208.json)。base-runtime.json固定实际106摘要与原生契约；既有构建仓使用同一受保护密钥保存base-106.apk.enc。当前正式资源候选107已通过原证书v1/v2、16KB ZIP对齐、791原生条目不变及Mock来源0门禁，见[107证据](../../.scratch/activity-images/evidence/android-final-107-20261208.json)；真机未验。下方102段落为此前能力与流程记录，路径中base版本按现行base-runtime.json读取。

当前可用链路为 `android-resource-apk.yml`：GitHub Ubuntu标准runner编译固定源码的UniApp资源，复用已核原生壳并用原证书重签。运行过程不调用DCloud云打包；基础原生壳已在2026-12-07通过完整云打包更新到含安全会话模块的102，来源和原签名见[原生证据](../../.scratch/app-session-secure-storage/android-native-102.json)。完整Gradle离线构建尚缺官方Android5.34 SDK与Android AppKey，不能把资源重签称为已完成完整离线构建。

## 资源重签入口

构建资产维护在本仓 `infra/android-offline`，镜像到已有构建仓 `chencheng147/juluo-ios-offline-builder` 的 `android/`，workflow映射到 `.github/workflows/android-resource-apk.yml`。本目录和构建仓副本须一致。GitHub工作流只接受完整40位source_sha；先main验证，再同步android/main并固定源码SHA。版本号为已核基线baseVersionCode+该workflow运行序号；重试同一run保持同号，更新原生基线后不沿用旧100底数。

基础APK固定摘要、包名、AppID、5.34运行时、签名及源码原生契约记录在 `base-runtime.json`。原生插件目录、manifest（除versionCode）变化均拒绝资源路径。新增原生功能先走完整重建并登记新的真实基础包，不能直接修改摘要绕过。

基础APK以AES-256-GCM密文保存于构建仓 `.android-base/base-102.apk.enc`；解密密钥、原签名库和密码通过Actions Secrets注入，不公开应用源码、原始APK或签名秘密。基础包来源、证书、非App资源、所有DEX/SO均逐字节核对；Android二进制Manifest仅修改versionCode。生成资源校验5.34、正式API/功能开关与Mock排除后，移除旧签名、zipalign并签名。产物检查实际APK包名/聚落/版本/arm64、原证书v1/v2签名、16KB ZIP对齐、www资源摘要与原生条目不变。

必要Secrets：沿用 `SOURCE_REPO_URL`、`SOURCE_REPO_SSH_KEY`；新增 `ANDROID_SIGNING_JSON`、`ANDROID_KEYSTORE_BASE64`、`ANDROID_BASE_APK_KEY`。不写入工作流源码或构建参数；仅上传 `out/juluo.apk` 与公开校验证据，临时签名材料在always步骤清理。现有公开构建仓使用GitHub标准Ubuntu runner，不购买runner或套餐。GitHub自身可能排队；不承诺零等待。

本地使用：

```powershell
node --test infra/android-offline/tests/*.test.mjs
$env:ANDROID_BASE_APK='/absolute/path/base.apk'
$env:ANDROID_APP_RESOURCES='/absolute/path/app-resources'
$env:ANDROID_SOURCE_ROOT=(Get-Location).Path
python -m unittest discover -s infra/android-offline/tests -p 'test_*.py'
$env:ANDROID_BUILD_TOOLS='/absolute/path/build-tools/35.0.0'
python infra/android-offline/scripts/resign-apk.py --base $env:ANDROID_BASE_APK --source . --resources $env:ANDROID_APP_RESOURCES --inputs C:/Users/Administrator/Desktop/ziliao/mobile-signing --build 106 --output /absolute/path/juluo.apk
```

Python仅用标准库；Java17和官方Android build-tools35提供apksigner/aapt2/zipalign。build-tools Linux压缩包SHA1核对官方仓库XML。输出旁的 `*.verification.json` 记录实际包摘要、资源摘要、基础包、签名、运行时、版本与未验设备边界；CI追加sourceSha/builderSha/runId。

ZIP对齐通过不代表全部原生库ELF已适配16KB设备，也不代表真机可安装/冷启动/登录通过。基础包未验的设备状态继续保留。

## 完整离线构建前置检查

```powershell
node infra/android-offline/scripts/preflight.mjs --inputs C:/Users/Administrator/Desktop/ziliao/mobile-signing
```

私有目录预期 `android-appkey.secret`、`android-sdk-5.34.zip`、`signing.private.json`、`quanquan-release.keystore`、`quanquan-release.cer`。输入缺失或不符时退出2，仅报告错误码。尚未登记可信SDK摘要，脚本保持 `ready:false`；不能通过任意名为5.34的压缩包放行。此检查不阻止已验原生壳的资源重签。

注册值见 [签名基准](../../docs/mobile/native-signing.md)，本轮证据见 [验证](../../.scratch/android-offline-ci/validation.md)。

2026-12-05首个独立云构建已成功：run47472686269，0.1.0(101) APK，固定源码/构建仓及真实包SHA256记录于 [本轮证据](../../.scratch/android-offline-ci/ci-apk-verification.json)。下载后验原签名、身份/版本、编译器、正式开关与791原生条目一致。该历史包原生壳为基础100，真机未验；2026-12-07现行基线已更新到102，见上方入口。完整Gradle链路继续待Android SDK/AppKey。

2026-12-07安全存储最终资源CI已成功：run47768719731，原证书APK105，真实新102原生壳和b36fb729源码。下载再核v1/v2/v3、zipalign16KB、SecureSession模块及791原生项保持、正式资源/Mock排除通过；[最终证据](../../.scratch/app-session-secure-storage/android-release.json)。新增原生变化仍使用完整云构建，独立资源链路保持拒绝原生契约变化。
