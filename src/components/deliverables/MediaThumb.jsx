import { FileText, Image as ImageIcon, Play } from 'lucide-react'
import { isDocumentUrl } from '@/lib/media'
import { cn } from '@/lib/utils'

const isVideo = (url) => /\.(mp4|mov|webm|ogg|m4v)(\?|$)/i.test(url || '')

/**
 * A deliverable's first media as a small square thumbnail: the image, a
 * video's first frame with a play mark, a document mark, or a quiet
 * placeholder. `className` sets the size (default 28px).
 */
export function MediaThumb({ url, className }) {
  const box = cn('relative flex shrink-0 items-center justify-center overflow-hidden rounded-[5px] border bg-muted', 'size-7', className)
  if (!url) {
    return (
      <span className={box}>
        <ImageIcon className="size-3.5 text-muted-foreground/50" />
      </span>
    )
  }
  if (isDocumentUrl(url)) {
    return (
      <span className={box}>
        <FileText className="size-3.5 text-muted-foreground" />
      </span>
    )
  }
  if (isVideo(url)) {
    return (
      <span className={box}>
        <video src={url} muted playsInline preload="metadata" className="absolute inset-0 size-full object-cover" />
        <Play className="relative size-3 fill-white text-white drop-shadow" />
      </span>
    )
  }
  return (
    <span className={box}>
      <img src={url} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
    </span>
  )
}

export default MediaThumb
