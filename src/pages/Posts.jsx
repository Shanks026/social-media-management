import { useEffect } from 'react'
import { useHeader } from '@/components/misc/header-context'
import { DeliverablesTab } from '@/components/deliverables/DeliverablesTab'

/** The workspace's Deliverables page (/deliverables). */
export default function Posts() {
  const { setHeader } = useHeader()

  useEffect(() => {
    setHeader({
      title: 'Deliverables',
      breadcrumbs: [
        { label: 'Operations', href: '/deliverables' },
        { label: 'Deliverables', href: '/deliverables' },
      ],
    })
  }, [setHeader])

  return (
    <div className="p-8 max-w-[1400px] mx-auto animate-in fade-in duration-500">
      <DeliverablesTab />
    </div>
  )
}
