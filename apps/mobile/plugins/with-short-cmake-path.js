const { withGradleProperties, withProjectBuildGradle } = require('expo/config-plugins');

// Expo 58's package refactor passes Windows paths to tinyglobby as glob patterns.
// Normalize those absolute patterns before native mods run; otherwise prebuild
// can hang when run from the project directory. Leave glob escapes untouched.
if (process.platform === 'win32') {
  const glob = require('tinyglobby');
  for (const key of ['glob', 'globSync']) {
    const original = glob[key];
    if (original.fitnessWindowsPaths) continue;
    const normalize = (pattern) => typeof pattern === 'string' && /^[A-Za-z]:\\/.test(pattern)
      ? pattern.replace(/\\/g, '/') : pattern;
    const wrapped = (patterns, options) => original(
      Array.isArray(patterns) ? patterns.map(normalize) : normalize(patterns), options,
    );
    wrapped.fitnessWindowsPaths = true;
    glob[key] = wrapped;
  }
}

// Keep native object paths short on Windows, including after a fresh prebuild.
module.exports = function withShortCmakePath(config) {
  if (process.platform === 'win32') {
    config = withGradleProperties(config, (config) => {
      const property = config.modResults.find((item) => item.type === 'property' && item.key === 'android.cmakeVersion');
      if (property) property.value = '3.31.6';
      else config.modResults.push({ type: 'property', key: 'android.cmakeVersion', value: '3.31.6' });
      return config;
    });
  }
  return withProjectBuildGradle(config, (config) => {
    const marker = '// fitness: short Windows CMake staging path';
    if (!config.modResults.contents.includes(marker)) {
      config.modResults.contents += `
${marker}
if (System.getProperty("os.name").toLowerCase().contains("windows")) {
  subprojects {
    plugins.withId("com.android.library") {
      android.externalNativeBuild.cmake.buildStagingDirectory = new File(
        findProperty("fitness.cmakeStagingRoot") ?: System.getProperty("user.home") + "/.gradle/fitness-cxx-sdk58",
        project.name
      )
    }
  }
}
`;
    }
    return config;
  });
};
