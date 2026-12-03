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
    <div className="px-6 pt-6 pb-16 max-w-[1400px] mx-auto animate-page-fade-in">
      <DeliverablesTab />
    </div>
  )
}
