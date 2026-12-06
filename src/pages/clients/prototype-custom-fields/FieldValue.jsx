// PROTOTYPE (throwaway): read and edit one Custom field value by type.
import { useState } from 'react'
import { format, parseISO } from 'date-fns'
import {
  AlignLeft, Calendar, CheckSquare, CircleDollarSign, CircleDot, Hash, Link, ListChecks, Type, Check,
} from 'lucide-react'

import { useWorkspaceMoney } from '@/api/useWorkspaceMoney'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'

const ICONS = { Type, AlignLeft, Hash, CircleDollarSign, Calendar, CheckSquare, Link, CircleDot, ListChecks }
const TYPE_ICON = {
  text: 'Type', long_text: 'AlignLeft', number: 'Hash', money: 'CircleDollarSign', date: 'Calendar',
  checkbox: 'CheckSquare', url: 'Link', single_select: 'CircleDot', multi_select: 'ListChecks',
}

export function FieldTypeIcon({ type, className }) {
  const Icon = ICONS[TYPE_ICON[type]] ?? Type
  return <Icon className={cn('size-3.5 text-muted-foreground', className)} />
}

export function isEmpty(v) {
  return v == null || v === '' || (Array.isArray(v) && v.length === 0)
}

export function FieldDisplay({ field, value, emptyLabel = 'Empty', className }) {
  const { formatCurrency } = useWorkspaceMoney()
  if (field.type === 'checkbox') {
    return (
      <span className={cn('inline-flex items-center gap-1.5 text-sm', className)}>
        <span className={cn('size-4 rounded border flex items-center justify-center', value ? 'bg-foreground border-foreground text-background' : 'border-border')}>
          {value && <Check className="size-3" />}
        </span>
        {value ? 'Yes' : <span className="text-muted-foreground">No</span>}
      </span>
    )
  }
  if (isEmpty(value)) return <span className={cn('text-sm text-muted-foreground/60', className)}>{emptyLabel}</span>
  switch (field.type) {
    case 'money':
      return <span className={cn('text-sm tabular-nums', className)}>{formatCurrency(value)}</span>
    case 'number':
      return <span className={cn('text-sm tabular-nums', className)}>{Number(value).toLocaleString()}</span>
    case 'date':
      return <span className={cn('text-sm', className)}>{format(parseISO(value), 'd MMM yyyy')}</span>
    case 'url':
      return (
        <a href={value} target="_blank" rel="noreferrer" className={cn('text-sm underline underline-offset-2 truncate', className)}>
          {value.replace(/^https?:\/\//, '')}
        </a>
      )
    case 'single_select': {
      const o = field.options.find((x) => x.key === value)
      return <Badge tone={o?.color} dot>{o?.label ?? value}</Badge>
    }
    case 'multi_select':
      return (
        <span className={cn('flex flex-wrap gap-1', className)}>
          {value.map((k) => {
            const o = field.options.find((x) => x.key === k)
            return <Badge key={k} tone={o?.color} dot>{o?.label ?? k}</Badge>
          })}
        </span>
      )
    case 'long_text':
      return <span className={cn('text-sm whitespace-pre-wrap', className)}>{value}</span>
    default:
      return <span className={cn('text-sm', className)}>{value}</span>
  }
}

/** Controlled editor. `onCommit` fires on blur / Enter / pick for inline use. */
export function FieldInput({ field, value, onChange, onCommit, autoFocus, className }) {
  const { symbol } = useWorkspaceMoney()
  const commit = (v) => onCommit?.(v)
  switch (field.type) {
    case 'checkbox':
      return (
        <Checkbox
          checked={!!value}
          onCheckedChange={(v) => { onChange(!!v); commit(!!v) }}
          className={className}
        />
      )
    case 'long_text':
      return (
        <Textarea
          autoFocus={autoFocus}
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value)}
          onBlur={(e) => commit(e.target.value)}
          className={cn('min-h-20 text-sm', className)}
        />
      )
    case 'single_select':
      return (
        <Select value={value ?? ''} onValueChange={(v) => { const n = v === '__none' ? null : v; onChange(n); commit(n) }}>
          <SelectTrigger className={cn('h-8 w-full', className)}><SelectValue placeholder="Pick one" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="__none"><span className="text-muted-foreground">None</span></SelectItem>
            {field.options.filter((o) => !o.is_archived || o.key === value).map((o) => (
              <SelectItem key={o.key} value={o.key}><Badge tone={o.color} dot>{o.label}</Badge></SelectItem>
            ))}
          </SelectContent>
        </Select>
      )
    case 'multi_select':
      return <MultiSelectInput field={field} value={value ?? []} onChange={(v) => { onChange(v); commit(v) }} className={className} />
    default: {
      const type = field.type === 'date' ? 'date' : field.type === 'number' || field.type === 'money' ? 'number' : field.type === 'url' ? 'url' : 'text'
      const parse = (raw) => (type === 'number' ? (raw === '' ? null : Number(raw)) : raw)
      return (
        <div className={cn('relative w-full', className)}>
          {field.type === 'money' && <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">{symbol}</span>}
          <Input
            autoFocus={autoFocus}
            type={type}
            value={value ?? ''}
            placeholder={field.type === 'url' ? 'https://' : ''}
            onChange={(e) => onChange(parse(e.target.value))}
            onBlur={(e) => commit(parse(e.target.value))}
            onKeyDown={(e) => { if (e.key === 'Enter') commit(parse(e.currentTarget.value)) }}
            className={cn('h-8 text-sm', field.type === 'money' && 'pl-6')}
          />
        </div>
      )
    }
  }
}

function MultiSelectInput({ field, value, onChange, className }) {
  const [open] = useState(true)
  if (!open) return null
  return (
    <div className={cn('flex flex-wrap gap-1', className)}>
      {field.options.filter((o) => !o.is_archived || value.includes(o.key)).map((o) => {
        const on = value.includes(o.key)
        return (
          <button
            type="button"
            key={o.key}
            onClick={() => onChange(on ? value.filter((k) => k !== o.key) : [...value, o.key])}
            className={cn('rounded-md transition-opacity', !on && 'opacity-40 hover:opacity-80')}
          >
            <Badge tone={o.color} dot>{o.label}</Badge>
          </button>
        )
      })}
    </div>
  )
}
