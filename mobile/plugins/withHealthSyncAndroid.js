const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withDangerousMod,
  withAppBuildGradle,
  withProjectBuildGradle,
  withAndroidColors,
} = require('@expo/config-plugins');

const NETWORK_SECURITY_CONFIG = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="true">
        <trust-anchors>
            <certificates src="system" />
            <certificates src="user" />
        </trust-anchors>
    </base-config>
    <domain-config cleartextTrafficPermitted="false">
        <domain includeSubdomains="true">doctor-appointment-system-updated.onrender.com</domain>
        <trust-anchors>
            <certificates src="system" />
        </trust-anchors>
    </domain-config>
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="true">localhost</domain>
        <domain includeSubdomains="true">10.0.2.2</domain>
        <domain includeSubdomains="true">192.168.0.0/16</domain>
    </domain-config>
</network-security-config>
`;

function withQueriesAndApplicationFlags(config) {
  return withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;

    const app = manifest.application?.[0];
    if (app) {
      app.$['android:networkSecurityConfig'] = '@xml/network_security_config';
      app.$['android:allowBackup'] = 'false';
      app.$['android:hardwareAccelerated'] = 'true';
      app.$['android:largeHeap'] = 'true';
    }

    if (!manifest.queries) {
      manifest.queries = [];
    }
    if (manifest.queries.length === 0) {
      manifest.queries.push({});
    }
    const queryBlock = manifest.queries[0];

    const packagesToEnsure = [
      'com.whatsapp',
      'com.whatsapp.w4b',
      'com.google.android.apps.nbu.paisa.user',
      'net.one97.paytm',
      'com.phonepe.app',
      'in.org.npci.upiapp',
      'com.slicepay.app',
      'com.dreamplug.androidapp',
      'com.mobikwik_new',
    ];
    queryBlock.package = queryBlock.package || [];
    for (const pkgName of packagesToEnsure) {
      const exists = queryBlock.package.some((p) => p.$?.['android:name'] === pkgName);
      if (!exists) {
        queryBlock.package.push({ $: { 'android:name': pkgName } });
      }
    }

    queryBlock.intent = queryBlock.intent || [];
    for (const scheme of ['whatsapp', 'upi']) {
      const exists = queryBlock.intent.some((intent) =>
        intent.data?.some((d) => d.$?.['android:scheme'] === scheme)
      );
      if (!exists) {
        queryBlock.intent.push({
          action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
          data: [{ $: { 'android:scheme': scheme } }],
        });
      }
    }

    return mod;
  });
}

function withNetworkSecurityXml(config) {
  return withDangerousMod(config, [
    'android',
    async (mod) => {
      const xmlDir = path.join(
        mod.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'res',
        'xml'
      );
      fs.mkdirSync(xmlDir, { recursive: true });
      fs.writeFileSync(
        path.join(xmlDir, 'network_security_config.xml'),
        NETWORK_SECURITY_CONFIG,
        'utf8'
      );
      return mod;
    },
  ]);
}

function withNotificationColor(config) {
  return withAndroidColors(config, (mod) => {
    const colors = mod.modResults.resources.color || [];
    if (!colors.some((c) => c.$?.name === 'notification_color')) {
      colors.push({ $: { name: 'notification_color' }, _: '#6C5CE7' });
    }
    mod.modResults.resources.color = colors;
    return mod;
  });
}

function withReleaseKeystoreConfig(config) {
  return withAppBuildGradle(config, (mod) => {
    let contents = mod.modResults.contents;
    if (contents.includes('keystore.properties')) {
      return mod;
    }

    const keystoreLoader = `def keystorePropertiesFile = rootProject.file("keystore.properties")
def keystoreProperties = new Properties()
if (keystorePropertiesFile.exists()) {
    keystoreProperties.load(new FileInputStream(keystorePropertiesFile))
}
`;

    contents = contents.replace('android {', `${keystoreLoader}\nandroid {`);

    contents = contents.replace(
      /signingConfigs\s*\{\s*debug\s*\{[\s\S]*?\}\s*\}/,
      (match) => `${match.slice(0, -1)}
        release {
            if (keystorePropertiesFile.exists()) {
                storeFile file("\${keystoreProperties['storeFile']}")
                storePassword keystoreProperties['storePassword']
                keyAlias keystoreProperties['keyAlias']
                keyPassword keystoreProperties['keyPassword']
            }
        }
    }`
    );

    contents = contents.replace(
      /release\s*\{([^}]*?)signingConfig\s+signingConfigs\.debug/,
      'release {$1signingConfig keystorePropertiesFile.exists() ? signingConfigs.release : signingConfigs.debug'
    );

    mod.modResults.contents = contents;
    return mod;
  });
}

function withCmakePathLengthFix(config) {
  return withProjectBuildGradle(config, (mod) => {
    if (mod.modResults.contents.includes('CMAKE_OBJECT_PATH_MAX')) {
      return mod;
    }
    const patch = `
subprojects { subproj ->
    subproj.plugins.withId("com.android.library") {
        def applyCmakeFix = {
            try {
                def androidExt = subproj.extensions.findByName("android")
                if (androidExt != null) {
                    def cmakeDef = androidExt.defaultConfig?.externalNativeBuild?.cmake
                    if (cmakeDef != null && !cmakeDef.arguments.contains("-DCMAKE_OBJECT_PATH_MAX=128")) {
                        cmakeDef.arguments("-DCMAKE_OBJECT_PATH_MAX=128")
                    }
                    def extCmake = androidExt.externalNativeBuild?.cmake
                    if (extCmake != null) {
                        extCmake.buildStagingDirectory = new File(rootProject.projectDir.parentFile, ".cxx/" + subproj.name.replace(":", "_"))
                    }
                }
            } catch (Exception ignored) {}
        }
        applyCmakeFix()
        if (!subproj.state.executed) {
            subproj.afterEvaluate { applyCmakeFix() }
        }
    }
}
`;
    mod.modResults.contents = `${mod.modResults.contents}\n${patch}`;
    return mod;
  });
}

module.exports = function withHealthSyncAndroid(config) {
  config = withQueriesAndApplicationFlags(config);
  config = withNetworkSecurityXml(config);
  config = withNotificationColor(config);
  config = withReleaseKeystoreConfig(config);
  config = withCmakePathLengthFix(config);
  return config;
};
