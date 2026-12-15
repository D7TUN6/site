import type { Lang } from '@/types/content'

export type UiCopy = {
  account: string
  cart: string
  light: string
  dark: string
  themeToggle: string
  musicBack: string
  newsBack: string
  blogBack: string
  shopBack: string
  galleryBack: string
  videoBack: string
  shopAddToCart: string
  shopToCart: string
  shopEmpty: string
  cartEmpty: string
  cartClear: string
  cartTotal: string
  authLogin: string
  authRegister: string
  authLogout: string
  authSignInHint: string
  authGoToAccount: string
  adminTitle: string
  adminLoginRequired: string
  adminGoToAccount: string
  mainPageBack: string
  shopTitle: string
  accountTitle: string
  login: string
  register: string
  switchLangLabel: string
  cartDisabledTitle: string
  cartDisabledMessage: string
  settingsTitle: string
  settingsLanguage: string
  settingsTheme: string
  settingsPerformance: string
  settingsPerformanceHint: string
  settingsEffects: string
  settingsEffectsDesc: string
  settingsA11y: string
  settingsA11yDesc: string
}

const copy: Record<Lang, UiCopy> = {
  en: {
    account: 'account',
    cart: 'cart',
    light: 'light',
    dark: 'dark',
    themeToggle: 'toggle theme',
    musicBack: 'back to discography',
    newsBack: 'back to news',
    blogBack: 'back to blog',
    shopBack: 'back to shop',
    galleryBack: 'back to gallery',
    videoBack: 'back to video',
    shopAddToCart: 'add to cart',
    shopToCart: 'cart',
    shopEmpty: 'no results.',
    cartEmpty: 'your cart is empty.',
    cartClear: 'clear',
    cartTotal: 'total',
    authLogin: 'login',
    authRegister: 'register',
    authLogout: 'logout',
    authSignInHint: 'sign in or register',
    authGoToAccount: 'go to account',
    adminTitle: 'admin',
    adminLoginRequired: 'admin login is required',
    adminGoToAccount: 'go to account',
    mainPageBack: 'back to discography',
    shopTitle: 'shop',
    accountTitle: 'account',
    login: 'login',
    register: 'register',
    switchLangLabel: 'switch to english',
    cartDisabledTitle: 'orders temporarily unavailable',
    cartDisabledMessage: 'please try again later.',
    settingsTitle: 'settings',
    settingsLanguage: 'language',
    settingsTheme: 'theme',
    settingsPerformance: 'performance',
    settingsPerformanceHint: 'lower = lighter, higher = richer',
    settingsEffects: 'crt effects',
    settingsEffectsDesc: 'rgb bleed / noise / rolling bar / bloom',
    settingsA11y: 'low-vision mode',
    settingsA11yDesc: 'high contrast, larger text, no flicker',
  },
  ru: {
    account: 'кабинет',
    cart: 'корзина',
    light: 'свет',
    dark: 'тьма',
    themeToggle: 'переключить тему',
    musicBack: 'назад к дискографии',
    newsBack: 'назад к новостям',
    blogBack: 'назад к блогу',
    shopBack: 'назад в магазин',
    galleryBack: 'назад в галерею',
    videoBack: 'назад к видео',
    shopAddToCart: 'в корзину',
    shopToCart: 'корзина',
    shopEmpty: 'ничего не найдено.',
    cartEmpty: 'корзина пустая.',
    cartClear: 'очистить',
    cartTotal: 'итого',
    authLogin: 'вход',
    authRegister: 'регистрация',
    authLogout: 'выйти',
    authSignInHint: 'войдите или зарегистрируйтесь',
    authGoToAccount: 'перейти',
    adminTitle: 'админка',
    adminLoginRequired: 'нужен admin вход через кабинет',
    adminGoToAccount: 'перейти в кабинет',
    mainPageBack: 'назад к дискографии',
    shopTitle: 'магазин',
    accountTitle: 'личный кабинет',
    login: 'вход',
    register: 'регистрация',
    switchLangLabel: 'переключить на русский',
    cartDisabledTitle: 'оформление заказов временно недоступно',
    cartDisabledMessage: 'пожалуйста, попробуйте позже.',
    settingsTitle: 'настройки',
    settingsLanguage: 'язык',
    settingsTheme: 'тема',
    settingsPerformance: 'производительность',
    settingsPerformanceHint: 'ниже = легче, выше = богаче',
    settingsEffects: 'эффекты элт',
    settingsEffectsDesc: 'rgb bleed / noise / rolling bar / bloom',
    settingsA11y: 'режим слабовидящих',
    settingsA11yDesc: 'высокий контраст, крупный текст, без мерцания',
  },
}

export function getUiCopy(lang: Lang): UiCopy {
  return copy[lang]
}
