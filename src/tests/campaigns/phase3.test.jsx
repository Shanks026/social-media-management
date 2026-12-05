import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest'
import { renderHook, waitFor, render, screen, fireEvent, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { createWrapper } from '../test-utils'

// ─── Mocks ────────────────────────────────────────────────────────────────────

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: vi.fn(),
    from: vi.fn(),
  },
}))

// sonner toast mock
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

import { supabase } from '@/lib/supabase'
import { toast } from 'sonner'

// ─── Shared test data ─────────────────────────────────────────────────────────

const baseCampaignData = {
  campaign_id: 'camp-1',
  campaign_name: 'Summer Launch',
  goal: 'Drive 500 sign-ups',
  agency_name: 'Test Agency',
  logo_url: 'https://example.com/logo.png',
  branding_agency_sidebar: true,
  branding_powered_by: true,
  posts: [
    {
      post_id: 'post-1',
      title: 'First Post',
      content: 'Content here',
      platform: ['instagram'],
      target_date: '2026-04-01T00:00:00Z',
      media_urls: [],
      status: 'PENDING_APPROVAL',
      version_number: 1,
      review_token: 'token-post-1',
    },
    {
      post_id: 'post-2',
      title: 'Second Post',
      content: null,
      platform: ['linkedin'],
      target_date: null,
      media_urls: ['https://example.com/image.jpg'],
      status: 'PENDING_APPROVAL',
      version_number: 1,
      review_token: 'token-post-2',
    },
  ],
}

// ─── Group A — Token RPC / useCampaignReview hook ────────────────────────────

describe('Group A — Token RPC / useCampaignReview hook', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns campaign data for a valid token', async () => {
    const { useCampaignReview } = await import('@/api/campaigns')
    supabase.rpc.mockResolvedValue({ data: [baseCampaignData], error: null })

    const { result } = renderHook(() => useCampaignReview('valid-token'), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toMatchObject({ campaign_name: 'Summer Launch' })
    expect(supabase.rpc).toHaveBeenCalledWith('get_campaign_by_review_token', {
      p_token: 'valid-token',
    })
  })

  it('returns null for an invalid / unknown token (empty array)', async () => {
    const { useCampaignReview } = await import('@/api/campaigns')
    supabase.rpc.mockResolvedValue({ data: [], error: null })

    const { result } = renderHook(() => useCampaignReview('bad-token'), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toBeNull()
  })

  it('posts array contains only PENDING_APPROVAL posts (filtered by RPC)', async () => {
    const { useCampaignReview } = await import('@/api/campaigns')
    supabase.rpc.mockResolvedValue({ data: [baseCampaignData], error: null })

    const { result } = renderHook(() => useCampaignReview('valid-token'), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    // All posts in the mock have status PENDING_APPROVAL — confirm length
    expect(result.current.data.posts).toHaveLength(2)
  })

  it('is not enabled when token is falsy', async () => {
    const { useCampaignReview } = await import('@/api/campaigns')

    const { result } = renderHook(() => useCampaignReview(''), {
      wrapper: createWrapper(),
    })

    // Should not have triggered a fetch
    expect(result.current.fetchStatus).toBe('idle')
    expect(supabase.rpc).not.toHaveBeenCalled()
  })
})

// ─── Group B — Page states ────────────────────────────────────────────────────

// Every exported function is wrapped in vi.fn around the real implementation:
// Group A exercises the real hooks against the mocked supabase client, while
// later groups stub them per test with vi.mocked(...).mockReturnValue.
vi.mock('@/api/campaigns', async (importOriginal) => {
  const actual = await importOriginal()
  return Object.fromEntries(
    Object.entries(actual).map(([name, value]) => [
      name,
      typeof value === 'function' ? vi.fn(value) : value,
    ]),
  )
})

vi.mock('@/api/useGlobalPosts', () => ({
  useGlobalPosts: vi.fn(() => ({ data: [], isLoading: false })),
}))

function renderReview(token = 'test-token') {
  return render(
    <MemoryRouter initialEntries={[`/campaign-review/${token}`]}>
      <Routes>
        <Route path="/campaign-review/:token" element={<CampaignReview />} />
      </Routes>
    </MemoryRouter>,
  )
}

// Lazy import after mocks are established
let CampaignReview
beforeEach(async () => {
  vi.resetModules()
  CampaignReview = (await import('@/pages/campaigns/CampaignReview')).default
})

describe('Group B — Page states', () => {
  beforeEach(() => vi.clearAllMocks())

  it('renders loading skeleton while fetching', async () => {
    const { useCampaignReview } = await import('@/api/campaigns')
    vi.mocked(useCampaignReview).mockReturnValue({ isLoading: true, isError: false, data: undefined })

    renderReview()

    // Skeleton elements present (no main content rendered)
    const skeletons = document.querySelectorAll('[data-slot="skeleton"]')
    expect(skeletons.length).toBeGreaterThan(0)
  })

  it('shows error state with refresh button on fetch error', async () => {
    const { useCampaignReview } = await import('@/api/campaigns')
    vi.mocked(useCampaignReview).mockReturnValue({ isLoading: false, isError: true, data: undefined })

    renderReview()

    expect(screen.getByText(/something went wrong/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /refresh/i })).toBeInTheDocument()
  })

  it('shows invalid token state when data is null', async () => {
    const { useCampaignReview } = await import('@/api/campaigns')
    vi.mocked(useCampaignReview).mockReturnValue({ isLoading: false, isError: false, data: null })

    renderReview()

    expect(screen.getByText(/this review link has expired/i)).toBeInTheDocument()
  })

  it('shows "nothing to review" when posts array is empty', async () => {
    const { useCampaignReview } = await import('@/api/campaigns')
    vi.mocked(useCampaignReview).mockReturnValue({
      isLoading: false,
      isError: false,
      data: { ...baseCampaignData, posts: [] },
    })

    renderReview()

    expect(screen.getByText(/nothing to review right now/i)).toBeInTheDocument()
  })

  it('renders two-panel layout when posts are present', async () => {
    const { useCampaignReview } = await import('@/api/campaigns')
    vi.mocked(useCampaignReview).mockReturnValue({
      isLoading: false,
      isError: false,
      data: baseCampaignData,
    })

    renderReview()

    // The selected deliverable's title shows in both the list and the main panel.
    expect(screen.getAllByText('First Post').length).toBeGreaterThan(0)
    expect(screen.getByText('Second Post')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /approve this deliverable/i })).toBeInTheDocument()
  })
})

// ─── Group C — Per-post actions ───────────────────────────────────────────────

describe('Group C — Per-post actions', () => {
  beforeEach(() => vi.clearAllMocks())

  it('approve calls submitCampaignPostReview with APPROVE and empty feedback', async () => {
    const { useCampaignReview, submitCampaignPostReview } = await import('@/api/campaigns')
    vi.mocked(useCampaignReview).mockReturnValue({
      isLoading: false,
      isError: false,
      data: baseCampaignData,
    })
    vi.mocked(submitCampaignPostReview).mockResolvedValue(undefined)

    renderReview()

    const approveBtn = screen.getByRole('button', { name: /approve this deliverable/i })
    await act(async () => fireEvent.click(approveBtn))

    expect(submitCampaignPostReview).toHaveBeenCalledWith('token-post-1', 'APPROVE', '')
  })

  it('request revisions calls submitCampaignPostReview with REQUEST_REVISIONS and trimmed feedback', async () => {
    const { useCampaignReview, submitCampaignPostReview } = await import('@/api/campaigns')
    vi.mocked(useCampaignReview).mockReturnValue({
      isLoading: false,
      isError: false,
      data: baseCampaignData,
    })
    vi.mocked(submitCampaignPostReview).mockResolvedValue(undefined)

    renderReview()

    const textarea = screen.getByPlaceholderText(/describe what needs to change/i)
    fireEvent.change(textarea, { target: { value: '  needs fixing  ' } })

    const reviseBtn = screen.getByRole('button', { name: /request revisions/i })
    await act(async () => fireEvent.click(reviseBtn))

    expect(submitCampaignPostReview).toHaveBeenCalledWith(
      'token-post-1',
      'REQUEST_REVISIONS',
      'needs fixing',
    )
  })

  it('request revisions button is disabled when feedback is empty', async () => {
    const { useCampaignReview } = await import('@/api/campaigns')
    vi.mocked(useCampaignReview).mockReturnValue({
      isLoading: false,
      isError: false,
      data: baseCampaignData,
    })

    renderReview()

    const reviseBtn = screen.getByRole('button', { name: /request revisions/i })
    expect(reviseBtn).toBeDisabled()
  })

  it('shows toast.error and keeps post in list when RPC fails', async () => {
    const { useCampaignReview, submitCampaignPostReview } = await import('@/api/campaigns')
    vi.mocked(useCampaignReview).mockReturnValue({
      isLoading: false,
      isError: false,
      data: baseCampaignData,
    })
    vi.mocked(submitCampaignPostReview).mockRejectedValue(new Error('DB error'))

    renderReview()

    const approveBtn = screen.getByRole('button', { name: /approve this deliverable/i })
    await act(async () => fireEvent.click(approveBtn))

    expect(toast.error).toHaveBeenCalledWith('Failed to submit — please try again')
    // Post is still shown in the left panel
    expect(screen.getAllByText('First Post').length).toBeGreaterThan(0)
  })
})

// ─── Group D — Progress + auto-advance ───────────────────────────────────────

describe('Group D — Progress + auto-advance', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows "0 of 2 posts reviewed" initially', async () => {
    const { useCampaignReview } = await import('@/api/campaigns')
    vi.mocked(useCampaignReview).mockReturnValue({
      isLoading: false,
      isError: false,
      data: baseCampaignData,
    })

    renderReview()

    expect(screen.getByText(/0 of 2 deliverables reviewed/i)).toBeInTheDocument()
  })

  it('shows "1 of 2 posts reviewed" after approving the first post', async () => {
    const { useCampaignReview, submitCampaignPostReview } = await import('@/api/campaigns')
    vi.mocked(useCampaignReview).mockReturnValue({
      isLoading: false,
      isError: false,
      data: baseCampaignData,
    })
    vi.mocked(submitCampaignPostReview).mockResolvedValue(undefined)

    renderReview()

    const approveBtn = screen.getByRole('button', { name: /approve this deliverable/i })
    await act(async () => fireEvent.click(approveBtn))

    expect(screen.getByText(/1 of 2 deliverables reviewed/i)).toBeInTheDocument()
  })

  it('shows completion screen after all posts are actioned', async () => {
    const { useCampaignReview, submitCampaignPostReview } = await import('@/api/campaigns')
    vi.mocked(useCampaignReview).mockReturnValue({
      isLoading: false,
      isError: false,
      data: { ...baseCampaignData, posts: [baseCampaignData.posts[0]] },
    })
    vi.mocked(submitCampaignPostReview).mockResolvedValue(undefined)

    renderReview()

    const approveBtn = screen.getByRole('button', { name: /approve this deliverable/i })
    await act(async () => fireEvent.click(approveBtn))

    expect(screen.getByText(/all posts reviewed/i)).toBeInTheDocument()
    expect(
      screen.getByText(/your feedback has been sent to the agency/i),
    ).toBeInTheDocument()
  })
})

// ─── Group E — Branding ───────────────────────────────────────────────────────

describe('Group E — Branding', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows agency logo when branding_agency_sidebar=true and logo_url set', async () => {
    const { useCampaignReview } = await import('@/api/campaigns')
    vi.mocked(useCampaignReview).mockReturnValue({
      isLoading: false,
      isError: false,
      data: { ...baseCampaignData, branding_agency_sidebar: true, logo_url: 'https://example.com/logo.png' },
    })

    renderReview()

    const logoImg = screen.getByAltText('Test Agency')
    expect(logoImg).toBeInTheDocument()
    expect(logoImg).toHaveAttribute('src', 'https://example.com/logo.png')
  })

  it('shows agency name text only when branding_agency_sidebar=true and no logo_url', async () => {
    const { useCampaignReview } = await import('@/api/campaigns')
    vi.mocked(useCampaignReview).mockReturnValue({
      isLoading: false,
      isError: false,
      data: { ...baseCampaignData, branding_agency_sidebar: true, logo_url: null },
    })

    renderReview()

    expect(screen.getByText('Test Agency')).toBeInTheDocument()
  })

  it('hides "Powered by Tercero" when branding_powered_by=false', async () => {
    const { useCampaignReview } = await import('@/api/campaigns')
    vi.mocked(useCampaignReview).mockReturnValue({
      isLoading: false,
      isError: false,
      data: { ...baseCampaignData, branding_powered_by: false },
    })

    renderReview()

    expect(screen.queryByText(/powered by tercero/i)).not.toBeInTheDocument()
  })

  it('shows "Powered by Tercero" when branding_powered_by=true', async () => {
    const { useCampaignReview } = await import('@/api/campaigns')
    vi.mocked(useCampaignReview).mockReturnValue({
      isLoading: false,
      isError: false,
      data: { ...baseCampaignData, branding_powered_by: true },
    })

    renderReview()

    expect(screen.getByText(/powered by tercero/i)).toBeInTheDocument()
  })
})

// ─── Group F — Share button (CampaignDetailPage) ──────────────────────────────

vi.mock('@/components/misc/header-context', () => ({
  useHeader: vi.fn().mockReturnValue({ setHeader: vi.fn() }),
}))
vi.mock('@/api/useSubscription', () => ({
  useSubscription: vi.fn().mockReturnValue({ data: { agency_name: 'Test Agency', logo_url: null } }),
}))
// An Owner unless a test says otherwise; the review link is Owner/Admin (#280).
vi.mock('@/api/usePermissions', async () => {
  const { resolveCapabilities } = await import('@/lib/permissions')
  return { usePermissions: vi.fn(() => resolveCapabilities({ role: 'owner', permissions: {} })) }
})

const baseCampaignRow = {
  id: 'camp-1',
  client_id: 'client-1',
  name: 'Q2 Launch',
  goal: 'Drive sign-ups',
  status: 'ACTIVE',
  start_date: null,
  end_date: null,
  budget: null,
}

let createLink
async function stubReviewLink(token = 'campaign-review-token-abc') {
  const campaigns = await import('@/api/campaigns')
  const { usePermissions } = await import('@/api/usePermissions')
  const { resolveCapabilities } = await import('@/lib/permissions')
  vi.mocked(usePermissions).mockReturnValue(resolveCapabilities({ role: 'owner', permissions: {} }))
  vi.mocked(campaigns.useCampaignReviewLink).mockReturnValue({ data: token })
  createLink = vi.fn().mockResolvedValue('campaign-review-token-new')
  vi.mocked(campaigns.useCreateCampaignReviewLink).mockReturnValue({ mutateAsync: createLink, isPending: false })
}

describe('Group F — Send for Approval button', () => {
  // Load the page once, outside any test's 5s budget. Its first (cold) import
  // pulls in the whole campaign detail tree, and under a full parallel run that
  // alone could exceed the timeout of whichever test happened to go first.
  beforeAll(async () => {
    await import('@/pages/campaigns/CampaignDetailPage')
  }, 30_000)

  beforeEach(async () => {
    vi.clearAllMocks()
    await stubReviewLink()
  })

  it('shows Share Review Link button when PENDING_APPROVAL posts exist', async () => {
    const campaigns = await import('@/api/campaigns')
    vi.mocked(campaigns.useCampaign).mockReturnValue({ data: baseCampaignRow, isLoading: false })
    vi.mocked(campaigns.useCampaignAnalytics).mockReturnValue({ data: { total_posts: 1, published_posts: 0, on_time_posts: 0, avg_approval_days: null, platform_distribution: {}, budget: null, total_invoiced: 0, total_collected: 0 }, isLoading: false })
    vi.mocked(campaigns.useCampaignInvoices).mockReturnValue({ data: [], isLoading: false })
    const { useGlobalPosts } = await import('@/api/useGlobalPosts')
    vi.mocked(useGlobalPosts).mockReturnValue({ data: [{ id: 'p1', status: 'PENDING_APPROVAL', campaign_id: 'camp-1', title: 'Post', platform: [], target_date: null, media_urls: [] }], isLoading: false })

    const CampaignDetailPage = (await import('@/pages/campaigns/CampaignDetailPage')).default
    render(
      <MemoryRouter initialEntries={['/campaigns/camp-1']}>
        <Routes>
          <Route path="/campaigns/:campaignId" element={<CampaignDetailPage />} />
        </Routes>
      </MemoryRouter>,
      { wrapper: createWrapper() },
    )

    expect(screen.getByRole('button', { name: /send for approval/i })).toBeInTheDocument()
  })

  it('hides Share Review Link button when no PENDING_APPROVAL posts', async () => {
    const campaigns = await import('@/api/campaigns')
    vi.mocked(campaigns.useCampaign).mockReturnValue({ data: baseCampaignRow, isLoading: false })
    vi.mocked(campaigns.useCampaignAnalytics).mockReturnValue({ data: { total_posts: 1, published_posts: 1, on_time_posts: 1, avg_approval_days: null, platform_distribution: {}, budget: null, total_invoiced: 0, total_collected: 0 }, isLoading: false })
    vi.mocked(campaigns.useCampaignInvoices).mockReturnValue({ data: [], isLoading: false })
    const { useGlobalPosts } = await import('@/api/useGlobalPosts')
    vi.mocked(useGlobalPosts).mockReturnValue({ data: [{ id: 'p1', status: 'PUBLISHED', campaign_id: 'camp-1', title: 'Post', platform: [], target_date: null, media_urls: [] }], isLoading: false })

    const CampaignDetailPage = (await import('@/pages/campaigns/CampaignDetailPage')).default
    render(
      <MemoryRouter initialEntries={['/campaigns/camp-1']}>
        <Routes>
          <Route path="/campaigns/:campaignId" element={<CampaignDetailPage />} />
        </Routes>
      </MemoryRouter>,
      { wrapper: createWrapper() },
    )

    expect(screen.queryByRole('button', { name: /send for approval/i })).not.toBeInTheDocument()
  })

  it('shows Send for Approval locked for a Member (#280)', async () => {
    const campaigns = await import('@/api/campaigns')
    const { usePermissions } = await import('@/api/usePermissions')
    const { resolveCapabilities } = await import('@/lib/permissions')
    vi.mocked(usePermissions).mockReturnValue(resolveCapabilities({ role: 'member', permissions: {} }))
    vi.mocked(campaigns.useCampaign).mockReturnValue({ data: baseCampaignRow, isLoading: false })
    vi.mocked(campaigns.useCampaignAnalytics).mockReturnValue({ data: { total_posts: 1, published_posts: 0, on_time_posts: 0, avg_approval_days: null, platform_distribution: {}, budget: null, total_invoiced: 0, total_collected: 0 }, isLoading: false })
    vi.mocked(campaigns.useCampaignInvoices).mockReturnValue({ data: [], isLoading: false })
    const { useGlobalPosts } = await import('@/api/useGlobalPosts')
    vi.mocked(useGlobalPosts).mockReturnValue({ data: [{ id: 'p1', status: 'PENDING_APPROVAL', campaign_id: 'camp-1', title: 'Post', platform: [], target_date: null, media_urls: [] }], isLoading: false })

    const CampaignDetailPage = (await import('@/pages/campaigns/CampaignDetailPage')).default
    render(
      <MemoryRouter initialEntries={['/campaigns/camp-1']}>
        <Routes>
          <Route path="/campaigns/:campaignId" element={<CampaignDetailPage />} />
        </Routes>
      </MemoryRouter>,
      { wrapper: createWrapper() },
    )

    expect(screen.getByRole('button', { name: /send for approval/i })).toBeDisabled()
    // A Member never asks for the link.
    expect(campaigns.useCampaignReviewLink).toHaveBeenCalledWith('camp-1', { enabled: false })
  })

  it('creates a link when the Campaign has none yet', async () => {
    const campaigns = await import('@/api/campaigns')
    await stubReviewLink(null)
    vi.mocked(campaigns.useCampaign).mockReturnValue({ data: baseCampaignRow, isLoading: false })
    vi.mocked(campaigns.useCampaignAnalytics).mockReturnValue({ data: { total_posts: 1, published_posts: 0, on_time_posts: 0, avg_approval_days: null, platform_distribution: {}, budget: null, total_invoiced: 0, total_collected: 0 }, isLoading: false })
    vi.mocked(campaigns.useCampaignInvoices).mockReturnValue({ data: [], isLoading: false })
    const { useGlobalPosts } = await import('@/api/useGlobalPosts')
    vi.mocked(useGlobalPosts).mockReturnValue({ data: [{ id: 'p1', status: 'PENDING_APPROVAL', campaign_id: 'camp-1', title: 'Post', platform: [], target_date: null, media_urls: [] }], isLoading: false })

    const CampaignDetailPage = (await import('@/pages/campaigns/CampaignDetailPage')).default
    render(
      <MemoryRouter initialEntries={['/campaigns/camp-1']}>
        <Routes>
          <Route path="/campaigns/:campaignId" element={<CampaignDetailPage />} />
        </Routes>
      </MemoryRouter>,
      { wrapper: createWrapper() },
    )

    await act(async () => fireEvent.click(screen.getByRole('button', { name: /send for approval/i })))
    expect(createLink).toHaveBeenCalledWith('camp-1')
    expect(screen.getByDisplayValue(/\/campaign-review\/campaign-review-token-new$/)).toBeInTheDocument()
  })

  it('copies the review URL from the Send for Approval dialog', async () => {
    const writeMock = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeMock },
      writable: true,
      configurable: true,
    })

    const campaigns = await import('@/api/campaigns')
    vi.mocked(campaigns.useCampaign).mockReturnValue({ data: baseCampaignRow, isLoading: false })
    vi.mocked(campaigns.useCampaignAnalytics).mockReturnValue({ data: { total_posts: 1, published_posts: 0, on_time_posts: 0, avg_approval_days: null, platform_distribution: {}, budget: null, total_invoiced: 0, total_collected: 0 }, isLoading: false })
    vi.mocked(campaigns.useCampaignInvoices).mockReturnValue({ data: [], isLoading: false })
    const { useGlobalPosts } = await import('@/api/useGlobalPosts')
    vi.mocked(useGlobalPosts).mockReturnValue({ data: [{ id: 'p1', status: 'PENDING_APPROVAL', campaign_id: 'camp-1', title: 'Post', platform: [], target_date: null, media_urls: [] }], isLoading: false })

    const CampaignDetailPage = (await import('@/pages/campaigns/CampaignDetailPage')).default
    render(
      <MemoryRouter initialEntries={['/campaigns/camp-1']}>
        <Routes>
          <Route path="/campaigns/:campaignId" element={<CampaignDetailPage />} />
        </Routes>
      </MemoryRouter>,
      { wrapper: createWrapper() },
    )

    // "Send for Approval" opens the review-link dialog; copying is its own button.
    const shareBtn = screen.getByRole('button', { name: /send for approval/i })
    await act(async () => fireEvent.click(shareBtn))
    const copyBtn = screen.getByRole('button', { name: /copy review link/i })
    await act(async () => fireEvent.click(copyBtn))

    expect(writeMock).toHaveBeenCalledWith(
      expect.stringContaining('/campaign-review/campaign-review-token-abc'),
    )
    expect(toast.success).toHaveBeenCalledWith('Review link copied')
  })

  it('keeps the link on screen and reports the error when clipboard write fails', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
      writable: true,
      configurable: true,
    })

    const campaigns = await import('@/api/campaigns')
    vi.mocked(campaigns.useCampaign).mockReturnValue({ data: baseCampaignRow, isLoading: false })
    vi.mocked(campaigns.useCampaignAnalytics).mockReturnValue({ data: { total_posts: 1, published_posts: 0, on_time_posts: 0, avg_approval_days: null, platform_distribution: {}, budget: null, total_invoiced: 0, total_collected: 0 }, isLoading: false })
    vi.mocked(campaigns.useCampaignInvoices).mockReturnValue({ data: [], isLoading: false })
    const { useGlobalPosts } = await import('@/api/useGlobalPosts')
    vi.mocked(useGlobalPosts).mockReturnValue({ data: [{ id: 'p1', status: 'PENDING_APPROVAL', campaign_id: 'camp-1', title: 'Post', platform: [], target_date: null, media_urls: [] }], isLoading: false })

    const CampaignDetailPage = (await import('@/pages/campaigns/CampaignDetailPage')).default
    render(
      <MemoryRouter initialEntries={['/campaigns/camp-1']}>
        <Routes>
          <Route path="/campaigns/:campaignId" element={<CampaignDetailPage />} />
        </Routes>
      </MemoryRouter>,
      { wrapper: createWrapper() },
    )

    const shareBtn = screen.getByRole('button', { name: /send for approval/i })
    await act(async () => fireEvent.click(shareBtn))
    const copyBtn = screen.getByRole('button', { name: /copy review link/i })
    await act(async () => fireEvent.click(copyBtn))

    // The copy failed: the link stays on screen to copy by hand, and the user is told.
    expect(screen.getByText(/campaign review link/i)).toBeInTheDocument()
    expect(screen.getByDisplayValue(/\/campaign-review\/campaign-review-token-abc/)).toBeInTheDocument()
    expect(toast.error).toHaveBeenCalledWith('Could not copy — select and copy the link manually')
  })
})
