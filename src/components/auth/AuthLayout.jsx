/** Two-column shell for the sign-in and sign-up screens: the brand line on the left, form on the right. */
export default function AuthLayout({ children }) {
  return (
    <div className="min-h-screen w-full bg-background grid lg:grid-cols-2">
      {/* Left: one line about the product. Hidden on small screens; stays in
          view when the form is taller than the window. */}
      <aside className="sticky top-0 hidden h-screen items-center border-r bg-muted/40 p-12 lg:flex">
        <span className="absolute top-12 left-12 font-editorial text-2xl leading-none">Tercero</span>

        <div className="space-y-3">
          <h2 className="max-w-md text-4xl leading-tight font-normal tracking-tight text-balance">
            Run your agency from one place.
          </h2>
          <p className="text-base text-muted-foreground">
            Clients, content, approvals and invoices, together.
          </p>
        </div>
      </aside>

      {/* Right: the form */}
      <main className="flex items-center justify-center px-6 py-16">
        <div className="w-full max-w-[360px] space-y-6">
          {/* The mark shows here only when the left panel is hidden */}
          <div className="flex justify-center lg:hidden">
            <img
              src="/TerceroIcon.svg"
              alt="Tercero"
              className="size-8 object-contain dark:invert"
            />
          </div>
          {children}
        </div>
      </main>
    </div>
  )
}
