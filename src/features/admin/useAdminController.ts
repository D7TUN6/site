import { createEffect, createSignal, type Accessor, type Setter } from 'solid-js'
import type { AdminPanelProps } from '@/components/admin-panel'
import type { PublicConfig } from '@/lib/api/config'
import {
  adminLogin,
  adminLogout,
  createAdminBanner,
  createAdminMockOrder,
  createAdminRelease,
  createAdminShopProduct,
  deleteAdminBanner,
  deleteAdminRelease,
  deleteAdminReleaseCover,
  deleteAdminShopImage,
  deleteAdminShopProduct,
  deleteAdminUser,
  getAdminArtists,
  getAdminBanners,
  getAdminOrders,
  getAdminReleases,
  getAdminShop,
  getAdminSiteConfig,
  getAdminSubmissions,
  getAdminSupportTickets,
  getAdminUsers,
  reorderAdminGalleryEntries,
  reorderAdminGalleryImages,
  reorderAdminShopImages,
  reorderAdminVideoEntries,
  reviewAdminSubmission,
  updateAdminBanner,
  updateAdminOrder,
  updateAdminRelease,
  updateAdminShopProduct,
  updateAdminSiteConfig,
  updateAdminSupportTicket,
  updateAdminUser,
  uploadAdminReleaseCover,
  uploadAdminShopImages,
  verifyAdminArtist,
  type AdminBanner,
  type AdminOrder,
  type AdminUser,
} from '@/lib/api/admin'
import { collectionFromAdminBasePath, reloadCollectionManifest } from '@/lib/releaseManifest'
import type { AdminRelease, AdminShopProduct } from '@/types/admin'
import type { ShopProductStatus } from '@/types/shop'

type AdminControllerOptions = {
  isAdmin: Accessor<boolean>
  setIsAdmin: Setter<boolean>
  adminProfileEmail: Accessor<string>
  setAdminProfileEmail: Setter<string>
  publicConfig: Accessor<PublicConfig | null>
  isAdminRoute: Accessor<boolean>
  refreshPublicConfig: () => Promise<void>
  sections: Accessor<string[]>
  setAdminSections: Setter<string[]>
}

export function useAdminController(options: AdminControllerOptions) {
  const [adminReleases, setAdminReleases] = createSignal<AdminRelease[]>([])
  const releaseBasePath = () => {
    const tab = adminTab()
    if (tab === 'analogue') return '/api/admin/analogue/releases'
    if (tab === 'exethyl') return '/api/admin/exethyl/releases'
    if (tab === 'unreleases') return '/api/admin/unreleases/releases'
    return '/api/admin/releases'
  }
  const [adminShop, setAdminShop] = createSignal<AdminShopProduct[]>([])
  const [adminOrders, setAdminOrders] = createSignal<AdminOrder[]>([])
  const [adminTab, setAdminTab] = createSignal<string>('releases')
  const [adminEmail, setAdminEmail] = createSignal('')
  const [adminPassword, setAdminPassword] = createSignal('')
  const [adminStatus, setAdminStatus] = createSignal<'idle' | 'loading' | 'error'>('idle')
  const [adminMessage, setAdminMessage] = createSignal('')
  const [adminBanners, setAdminBanners] = createSignal<AdminBanner[]>([])
  const [adminUsers, setAdminUsers] = createSignal<AdminUser[]>([])
  const [adminSiteConfig, setAdminSiteConfig] = createSignal<Record<string, string | boolean>>({})
  const [adminOrderEdit, setAdminOrderEdit] = createSignal<
    Record<
      string,
      { status: string; trackingNumber: string; trackingStatus: string; shippingEta: string; comment: string }
    >
  >({})
  const [releaseEditOpen, setReleaseEditOpen] = createSignal<string | null>(null)
  const [releaseEdit, setReleaseEdit] = createSignal({
    albumName: '',
    notes: '',
    releaseType: 'album',
    releaseDate: '',
    hidden: false,
    links: { bandcamp: '', soundcloud: '' },
    trackMeta: {} as Record<string, { previewable: boolean; isMain: boolean }>,
    genres: { main: [] as string[], sub: [] as string[] },
  })
  const [shopEditOpen, setShopEditOpen] = createSignal<string | null>(null)
  const [shopEdit, setShopEdit] = createSignal({
    title: '',
    category: 'cd',
    price: 0,
    status: 'available' as ShopProductStatus,
    quantity: 0,
    descriptionEn: '',
    descriptionRu: '',
    coverImage: '',
  })

  createEffect(() => {
    const allowed = options.isAdmin() || options.sections().length > 0
    const basePath = releaseBasePath()
    if (options.isAdminRoute() && allowed) {
      void loadAdminData(basePath).catch(() => {
        setAdminReleases([])
        if (options.isAdmin()) {
          setAdminShop([])
          setAdminOrders([])
        }
      })
    }
  })

  async function loadAdminData(basePath = releaseBasePath()) {
    if (!options.isAdmin()) {
      const releasesPayload = await getAdminReleases(basePath)
      setAdminReleases(releasesPayload.releases ?? [])
      try {
        await reloadCollectionManifest(collectionFromAdminBasePath(basePath))
      } catch {}
      return
    }
    const [releasesPayload, shopPayload, ordersPayload, configPayload, bannersPayload, usersPayload] =
      await Promise.all([
        getAdminReleases(basePath),
        getAdminShop(),
        getAdminOrders(200),
        getAdminSiteConfig(),
        getAdminBanners(),
        getAdminUsers(),
      ])
    setAdminReleases(releasesPayload.releases ?? [])
    setAdminShop(shopPayload.products ?? [])
    setAdminOrders(ordersPayload.orders ?? [])
    setAdminSiteConfig(configPayload.config ?? {})
    setAdminBanners(bannersPayload.banners ?? [])
    setAdminUsers(usersPayload.users ?? [])
    // Reload public config for navbar and banners.
    try {
      await options.refreshPublicConfig()
    } catch {}
    // Reload the release manifest after admin actions.
    try {
      await reloadCollectionManifest(collectionFromAdminBasePath(basePath))
    } catch {}
  }

  async function submitAdminLogin() {
    setAdminStatus('loading')
    setAdminMessage('')
    try {
      const result = await adminLogin({ email: adminEmail().trim(), password: adminPassword() })
      const fullAdmin = result.isAdmin !== false
      options.setIsAdmin(fullAdmin)
      options.setAdminSections(fullAdmin ? ['analogue', 'exethyl'] : (result.sections ?? []))
      options.setAdminProfileEmail(adminEmail().trim().toLowerCase())
      await loadAdminData()
      setAdminStatus('idle')
    } catch (error) {
      setAdminStatus('error')
      setAdminMessage(error instanceof Error ? error.message : 'Unable to login')
    }
  }

  async function submitAdminLogout() {
    await adminLogout()
    options.setIsAdmin(false)
    options.setAdminSections([])
    options.setAdminProfileEmail('')
    setAdminReleases([])
    setAdminShop([])
    setAdminOrders([])
  }

  function openReleaseEditor(release: AdminRelease) {
    setReleaseEditOpen(release.slug)
    setReleaseEdit({
      albumName: release.albumName,
      notes: release.notes || '',
      releaseType: release.releaseType || 'album',
      releaseDate: release.releaseDate || '',
      hidden: release.hidden || false,
      links: {
        bandcamp: release.links?.bandcamp ?? '',
        soundcloud: release.links?.soundcloud ?? '',
      },
      trackMeta: Object.fromEntries(
        (release.tracks ?? []).map((track) => [
          track.filename,
          { previewable: track.previewable ?? false, isMain: track.isMain ?? false },
        ]),
      ),
      genres: {
        main: release.genres?.main ?? [],
        sub: release.genres?.sub ?? [],
      },
    })
  }

  async function saveReleaseEditor(release: AdminRelease): Promise<string> {
    const result = await updateAdminRelease(release.slug, releaseEdit(), releaseBasePath())
    const newSlug = (result as { slug?: string })?.slug || release.slug
    setReleaseEditOpen(null)
    // The caller handles track reordering and reloading to avoid stale order.
    return newSlug
  }

  async function removeRelease(release: AdminRelease) {
    await deleteAdminRelease(release.slug, releaseBasePath())
    await loadAdminData()
  }

  function openShopEditor(product?: AdminShopProduct) {
    setShopEditOpen(product?.slug ?? 'new')
    setShopEdit({
      title: product?.title ?? '',
      category: product?.category || 'cd',
      price: product?.price ?? 0,
      status: product?.status ?? 'available',
      quantity: product?.quantity ?? 0,
      descriptionEn: product?.description.en ?? '',
      descriptionRu: product?.description.ru ?? '',
      coverImage: product?.coverImage ?? '',
    })
  }

  async function saveShopEditor(product?: AdminShopProduct) {
    const edit = shopEdit()
    if (product) {
      await updateAdminShopProduct(product.slug, edit)
    } else {
      await createAdminShopProduct(edit)
    }
    setShopEditOpen(null)
    await loadAdminData()
  }

  async function removeShopProduct(product: AdminShopProduct) {
    await deleteAdminShopProduct(product.slug)
    await loadAdminData()
  }

  async function uploadShopImages(product: AdminShopProduct, files: FileList | null) {
    if (!files?.length) return
    await uploadAdminShopImages(product.slug, Array.from(files))
    await loadAdminData()
  }

  async function removeShopImage(product: AdminShopProduct, filename: string) {
    await deleteAdminShopImage(product.slug, filename)
    await loadAdminData()
  }

  async function setShopCover(product: AdminShopProduct, filename: string) {
    await updateAdminShopProduct(product.slug, { coverImage: filename })
    await loadAdminData()
  }

  const props: Omit<AdminPanelProps, 'lang'> = {
    get isAdmin() {
      return options.isAdmin()
    },
    adminTab,
    setAdminTab,
    adminReleases,
    adminShop,
    adminOrders,
    adminEmail,
    adminProfileEmail: options.adminProfileEmail,
    adminPassword,
    adminStatus,
    adminMessage,
    adminOrderEdit,
    setAdminOrderEdit,
    releaseEdit,
    setReleaseEdit,
    releaseEditOpen,
    setReleaseEditOpen,
    shopEdit,
    setShopEdit,
    shopEditOpen,
    setShopEditOpen,
    setAdminEmail,
    setAdminPassword,
    loadAdminData,
    submitAdminLogin,
    submitAdminLogout,
    openReleaseEditor,
    saveReleaseEditor,
    removeRelease,
    openShopEditor,
    saveShopEditor,
    removeShopProduct,
    uploadShopImages,
    removeShopImage,
    setShopCover,
    createAdminMockOrder,
    updateAdminOrder,
    adminBanners,
    adminUsers,
    adminSiteConfig,
    publicConfig: options.publicConfig,
    createAdminRelease: (d: { albumName: string; releaseType: string; notes?: string }) =>
      createAdminRelease(d, releaseBasePath()),
    uploadAdminReleaseCover: (slug: string, file: File) =>
      uploadAdminReleaseCover(slug, file, releaseBasePath()),
    deleteAdminReleaseCover: (slug: string) => deleteAdminReleaseCover(slug, releaseBasePath()),
    reorderAdminGalleryImages,
    reorderAdminGalleryEntries,
    reorderAdminVideoEntries,
    reorderAdminShopImages,
    getAdminSiteConfig,
    updateAdminSiteConfig,
    getAdminBanners,
    createAdminBanner,
    updateAdminBanner,
    deleteAdminBanner,
    getAdminUsers,
    updateAdminUser,
    deleteAdminUser,
    getAdminSubmissions,
    reviewAdminSubmission,
    getAdminArtists,
    verifyAdminArtist,
    getAdminSupportTickets,
    updateAdminSupportTicket,
    sections: options.sections,
    releaseBasePath,
  }

  return { props, setAdminReleases, setAdminShop, setAdminOrders, loadAdminData }
}
