import { Fragment } from 'react'
import { Link } from 'react-router-dom'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'

// The page trail in the header, set by each page through useHeader().
// BreadcrumbSeparator renders an <li>, so it sits beside the items in the
// <ol>, never inside one.
export function HeaderBreadcrumbs({ breadcrumbs }) {
  if (!breadcrumbs?.length) return null

  return (
    <Breadcrumb>
      <BreadcrumbList className="gap-1.5 text-[13px] font-normal sm:gap-1.5">
        {breadcrumbs.map((crumb, index) => {
          const isLast = index === breadcrumbs.length - 1
          return (
            <Fragment key={index}>
              <BreadcrumbItem>
                {crumb.href && !isLast ? (
                  <BreadcrumbLink asChild className="text-muted-foreground hover:text-foreground">
                    <Link to={crumb.href}>{crumb.label}</Link>
                  </BreadcrumbLink>
                ) : (
                  <BreadcrumbPage className="font-medium">{crumb.label}</BreadcrumbPage>
                )}
              </BreadcrumbItem>
              {!isLast && <BreadcrumbSeparator />}
            </Fragment>
          )
        })}
      </BreadcrumbList>
    </Breadcrumb>
  )
}
