"use client"

import type { ComponentProps, KeyboardEvent, ReactNode } from "react"
import { useMemo, useRef, useState } from "react"
import { SparklesIcon } from "lucide-react"

import { Textarea } from "@/components/ui/textarea"
import {
  SLASH_COMMANDS,
  expandSlashCommands,
  searchSlashCommands,
  type SlashCommandItem,
} from "@/lib/slash-commands"
import { cn } from "@/lib/utils"

type SlashPromptTextareaProps = Omit<ComponentProps<typeof Textarea>, "onChange" | "value"> & {
  value: string
  onValueChange: (nextValue: string) => void
  onSubmitShortcut?: () => void
  popoverPlacement?: "top" | "bottom"
  overlayBottomRight?: ReactNode
}

type ActiveSlashMatch = {
  start: number
  end: number
  query: string
}

function getSlashMatchAtCursor(value: string, cursor: number): ActiveSlashMatch | null {
  const before = value.slice(0, cursor)
  const match = /(^|\s)\/([a-z0-9-]*)$/i.exec(before)
  if (!match) return null
  const slashStart = before.length - match[2].length - 1
  return {
    start: slashStart,
    end: cursor,
    query: match[2],
  }
}

export function SlashPromptTextarea({
  value,
  onValueChange,
  onSubmitShortcut,
  popoverPlacement = "bottom",
  overlayBottomRight,
  className,
  onKeyDown,
  ...props
}: SlashPromptTextareaProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const [cursorPos, setCursorPos] = useState<number>(0)
  const [isDismissed, setIsDismissed] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)

  const slashMatch = useMemo(() => {
    if (isDismissed) return null
    return getSlashMatchAtCursor(value, cursorPos)
  }, [cursorPos, isDismissed, value])

  const suggestions = useMemo(() => {
    if (!slashMatch) return []
    return searchSlashCommands(slashMatch.query, 10)
  }, [slashMatch])

  const isMenuOpen = Boolean(slashMatch && suggestions.length > 0)
  const safeActiveIndex =
    suggestions.length > 0 ? Math.min(activeIndex, suggestions.length - 1) : 0

  const expandedPreview = useMemo(() => expandSlashCommands(value), [value])

  function insertCommand(item: SlashCommandItem) {
    const match = getSlashMatchAtCursor(value, cursorPos)
    if (!match) return
    const prefix = value.slice(0, match.start)
    const suffix = value.slice(match.end)
    const inserted = `/${item.command} `
    const nextValue = `${prefix}${inserted}${suffix}`
    const nextCursor = prefix.length + inserted.length
    onValueChange(nextValue)
    setCursorPos(nextCursor)
    setActiveIndex(0)
    setIsDismissed(false)
    requestAnimationFrame(() => {
      const el = textareaRef.current
      if (el) {
        el.focus()
        el.setSelectionRange(nextCursor, nextCursor)
      }
    })
  }

  function handleKeyDownInternal(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (isMenuOpen) {
      if (event.key === "ArrowDown") {
        event.preventDefault()
        setActiveIndex((i) => (i + 1) % suggestions.length)
        return
      }
      if (event.key === "ArrowUp") {
        event.preventDefault()
        setActiveIndex((i) => (i - 1 + suggestions.length) % suggestions.length)
        return
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault()
        const picked = suggestions[safeActiveIndex]
        if (picked) insertCommand(picked)
        return
      }
      if (event.key === "Escape") {
        event.preventDefault()
        setIsDismissed(true)
        return
      }
    } else if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && onSubmitShortcut) {
      event.preventDefault()
      onSubmitShortcut()
      return
    }
    onKeyDown?.(event)
  }

  return (
    <div className="relative flex flex-col gap-1.5">
      <div className="relative">
        <Textarea
          ref={textareaRef}
          value={value}
          className={className}
          onChange={(event) => {
            const nextCursor = event.currentTarget.selectionStart ?? event.currentTarget.value.length
            setCursorPos(nextCursor)
            setActiveIndex(0)
            setIsDismissed(false)
            onValueChange(event.currentTarget.value)
          }}
          onClick={(event) => {
            setCursorPos(event.currentTarget.selectionStart ?? value.length)
          }}
          onKeyUp={(event) => {
            if (
              event.key === "ArrowLeft" ||
              event.key === "ArrowRight" ||
              event.key === "Home" ||
              event.key === "End"
            ) {
              setCursorPos(event.currentTarget.selectionStart ?? value.length)
            }
          }}
          onBlur={() => {
            window.setTimeout(() => setIsDismissed(true), 120)
          }}
          onKeyDown={handleKeyDownInternal}
          {...props}
        />
        {overlayBottomRight}
      </div>

      {expandedPreview.expandedCount > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-border/70 bg-muted/30 px-2.5 py-1 text-[11px]">
          <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
            <SparklesIcon className="size-3 shrink-0 text-primary" />
            <span className="truncate">
              {expandedPreview.expandedCount} slash style
              {expandedPreview.expandedCount > 1 ? "s" : ""} active (auto-expanded on generate)
            </span>
          </span>
          <button
            type="button"
            onClick={() => onValueChange(expandedPreview.prompt)}
            className="shrink-0 rounded px-1.5 py-0.5 font-medium text-primary hover:bg-primary/10"
          >
            Expand now
          </button>
        </div>
      )}

      {isMenuOpen && (
        <div
          role="listbox"
          aria-label="Slash style commands"
          className={cn(
            "studio-panel absolute right-0 left-0 z-50 max-h-60 overflow-y-auto rounded-lg border bg-background/95 p-1 shadow-2xl backdrop-blur-xl",
            popoverPlacement === "top" ? "bottom-full mb-1.5" : "top-full mt-1.5"
          )}
        >
          <div className="flex items-center justify-between px-2 py-1 text-[10px] font-medium text-muted-foreground">
            <span>Slash styles ({SLASH_COMMANDS.length})</span>
            <span>↑↓ · Enter/Tab</span>
          </div>
          {suggestions.map((item, idx) => {
            const isSelected = idx === safeActiveIndex
            return (
              <button
                key={item.command}
                type="button"
                role="option"
                aria-selected={isSelected}
                onMouseDown={(event) => {
                  event.preventDefault()
                  insertCommand(item)
                }}
                onMouseEnter={() => setActiveIndex(idx)}
                className={cn(
                  "flex w-full items-start justify-between gap-2 rounded-md px-2 py-1.5 text-left transition-colors",
                  isSelected ? "bg-primary/12 text-foreground" : "hover:bg-muted/60"
                )}
              >
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-xs font-semibold text-primary">
                      /{item.command}
                    </span>
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                      {item.category}
                    </span>
                  </div>
                  <span className="truncate text-[11px] text-muted-foreground">
                    {item.expansion}
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
