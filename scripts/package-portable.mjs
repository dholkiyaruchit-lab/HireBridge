import { execSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Builds the portable zip artifact:
 * 1. electron-builder unpacked app dir (release/win-unpacked)
 * 2. drop `portable.marker` next to HireBridge.exe so the app stores data in
 *    `data\` beside the executable (and never auto-updates)
 * 3. zip the folder with Windows' built-in tar
 */
const root = process.cwd()
const unpackedDir = join(root, 'release', 'win-unpacked')

console.log('Building unpacked app for portable zip…')
execSync('npx electron-builder --win --dir', { cwd: root, stdio: 'inherit' })

writeFileSync(join(unpackedDir, 'portable.marker'), '')
console.log('Added portable.marker next to the executable.')

const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const zipPath = join(root, 'release', `HireBridge-${version}-portable.zip`)
rmSync(zipPath, { force: true })

console.log(`Creating ${zipPath} …`)
execSync(`tar -a -cf "${zipPath}" -C "${unpackedDir}" .`, {
  cwd: root,
  stdio: 'inherit'
})

console.log('Portable zip ready:', zipPath)
