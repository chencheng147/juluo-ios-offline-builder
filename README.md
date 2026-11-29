# juluo iOS offline GitHub builder

macOS GitHub Actions builder for the juluo UniApp iOS app. It does **not** use DCloud cloud packaging.

## Architecture

- Public builder repo: only workflows and scripts, no business source.
- Private source: pulled at run time from Gitee with `SOURCE_REPO_TOKEN`.
- App resources: built with `pnpm --filter @juluo/mobile build:app`.
- Native app: assembled from the DCloud iOS offline SDK plus the committed Xcode project.
- IPA: archived/exported with `xcodebuild`, uploaded to TestFlight with the App Store Connect API.

## Required secrets

| Secret | Meaning |
| --- | --- |
| `SOURCE_REPO_URL` | `https://gitee.com/superchenxiaodi/juluo.git` |
| `SOURCE_REPO_TOKEN` | Gitee read-only personal token |
| `IOS_OFFLINE_SDK_URL` | Direct HTTPS zip URL for the DCloud iOS offline SDK 5.34 |
| `IOS_DIST_P12_BASE64` | Base64 of `juluo-dist.p12` |
| `IOS_DIST_P12_PASSWORD` | p12 password |
| `IOS_PROFILE_BASE64` | Base64 of `juluo-app.mobileprovision` |
| `ASC_API_KEY_P8` | full `AuthKey_KV696W6V28.p8` content |
| `ASC_API_KEY_ID` | `KV696W6V28` |
| `ASC_API_KEY_ISSUER_ID` | `ae9a72e2-1fce-4ca3-9591-bd1e0d76a2fe` |

## One-time Mac step (later)

The offline SDK ships an `HBuilder.xcodeproj` template. On the remote Mac:

```bash
bash scripts/bootstrap-offline-project.sh /path/to/ios-offline-sdk.zip
```

Then commit the generated `ios/HBuilder-Integrate` directory (without `Pods/`, `build/`, signing material) back to this builder repo. The workflow expects:

```text
ios/HBuilder-Integrate/HBuilder.xcodeproj
```

## Trigger

Run the `iOS offline TestFlight` workflow with a `source_ref` input (default `main`).
