// Use the pinned local runtime on every host, including disconnected rebuilds.
const path = require('node:path')
require('electron')
module.exports = {
  appId: 'app.xbuilder.desktop',
  productName: 'X-Builder',
  electronDist: path.resolve('node_modules/electron/dist'),
  directories: { output: 'release', buildResources: 'resources' },
  files: ['build/main.cjs', 'build/preload.cjs', 'build/renderer/**/*', 'package.json'],
  extraResources: [
    {from:'build/stdio.cjs',to:'x-builder/stdio.cjs'},
    {from:'skills/x-builder',to:'x-builder/skills/x-builder',filter:['**/*']},
  ],
  asar: true, npmRebuild: false,
  // Let Windows release the freshly copied executable before embedding ASAR metadata.
  afterExtract: async ({ electronPlatformName }) => {
    if (electronPlatformName === 'win32') await new Promise(resolve => setTimeout(resolve, 3000))
  },
  artifactName: 'X-Builder-${version}-${os}-${arch}.${ext}',
  fileAssociations: [
    { ext: 'xdiagram', name: 'X-Builder Diagram', mimeType: 'application/x-xbuilder-diagram', role: 'Viewer' },
    { ext: 'xtable', name: 'X-Builder Table', mimeType: 'application/x-xbuilder-table', role: 'Viewer' },
  ],
  win: { target: 'nsis', signAndEditExecutable: false },
  nsis: { oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true, deleteAppDataOnUninstall: false },
  mac: { target: 'dmg', category: 'public.app-category.productivity', identity: null },
  linux: {
    target: ['AppImage', 'deb'], category: 'Office', executableName: 'x-builder',
    maintainer: 'X-Builder', desktop: { entry: { StartupWMClass: 'X-Builder' } },
  },
}
