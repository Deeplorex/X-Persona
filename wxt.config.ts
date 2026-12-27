import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'wxt';

// See https://wxt.dev/api/reference/wxt/interfaces/inlineconfig.html
export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifest: {
    default_locale: 'en',
    name: '__MSG_extName__',
    short_name: 'X-Persona',
    description: '__MSG_extDescription__',
    version: '1.0.0',
    permissions: ['storage'],
    host_permissions: ['https://x.com/*', 'https://twitter.com/*', 'https://*/*'],
    // 点击插件图标 = 在新标签页打开配置页
    action: {},
    options_ui: {
      page: 'options.html',
      open_in_tab: true,
    },
  },
});
