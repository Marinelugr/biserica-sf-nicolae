import { Node, mergeAttributes } from '@tiptap/core'

// <video controls> în conținut (fișier din Storage-ul nostru). Bloc atomic: se mută/șterge ca un întreg.
export const VideoNode = Node.create({
  name: 'video',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return { src: { default: null } }
  },
  parseHTML() {
    return [{ tag: 'video[src]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['video', mergeAttributes({ controls: 'true', preload: 'metadata', playsinline: 'true' }, HTMLAttributes)]
  },
})
