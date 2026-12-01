import { defineConfig } from 'wxt';

// 文档：https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: '机票比价助手',
    description: '用你自己在各平台的登录状态，一键对比携程、同程、Trip.com 的含税机票价格。所有数据只留在你的浏览器里。',
    action: {
      default_title: '打开机票比价',
    },
  },
});
