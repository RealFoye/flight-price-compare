/** 点扩展图标时，打开比价页面 */
export default defineBackground(() => {
  browser.action.onClicked.addListener(() => {
    browser.tabs.create({ url: browser.runtime.getURL('/compare.html') });
  });
});
