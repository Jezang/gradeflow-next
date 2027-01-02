import type {MetadataRoute} from 'next';
import {PWA_MANIFEST_CONFIG} from '../lib/pwa-policy';

export default function manifest():MetadataRoute.Manifest{
 return {
  name:PWA_MANIFEST_CONFIG.name,
  short_name:PWA_MANIFEST_CONFIG.shortName,
  description:PWA_MANIFEST_CONFIG.description,
  start_url:PWA_MANIFEST_CONFIG.startUrl,
  scope:PWA_MANIFEST_CONFIG.scope,
  display:PWA_MANIFEST_CONFIG.display,
  background_color:PWA_MANIFEST_CONFIG.backgroundColor,
  theme_color:PWA_MANIFEST_CONFIG.themeColor,
  lang:PWA_MANIFEST_CONFIG.lang,
  icons:PWA_MANIFEST_CONFIG.icons,
 };
}
