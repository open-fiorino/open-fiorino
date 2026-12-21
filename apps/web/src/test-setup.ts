import { useLanguage } from './app/core/i18n';

await useLanguage('pl');
Object.defineProperty(navigator, 'languages', { value: ['pl-PL'], configurable: true });
