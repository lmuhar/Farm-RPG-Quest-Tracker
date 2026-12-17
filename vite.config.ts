import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { buildDescriptionMap, stripDescriptions } from './src/questDescriptions.ts'

// Quest descriptions are about a third of quests.json but only show in an
// expanded quest card. The app's quests.json import drops them, and
// virtual:quest-descriptions (imported on demand) serves them as their own
// chunk. Tests, the server, the extension and the sync script are unaffected.
export function questDescriptions(): Plugin {
  const isQuests = (id: string) => id.split('?')[0].replace(/\\/g, '/').endsWith('/src/data/quests.json')
  const virtualId = 'virtual:quest-descriptions'
  const questsFile = fileURLToPath(new URL('./src/data/quests.json', import.meta.url))
  return {
    name: 'quest-descriptions',
    enforce: 'pre',
    resolveId: (id) => (id === virtualId ? '\0' + virtualId : null),
    load(id) {
      if (id !== '\0' + virtualId) return null
      this.addWatchFile(questsFile)
      const map = buildDescriptionMap(JSON.parse(fs.readFileSync(questsFile, 'utf8')))
      return `export default JSON.parse(${JSON.stringify(JSON.stringify(map))})`
    },
    transform(code, id) {
      if (!isQuests(id)) return null
      return { code: JSON.stringify(stripDescriptions(JSON.parse(code))), map: null }
    },
  }
}

export default defineConfig({
  plugins: [questDescriptions(), react(), tailwindcss()],
})
