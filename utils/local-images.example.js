/* 内嵌 base64 图片数据示例（占位）。
 *
 * 出于图片版权原因，真实的 local-images.js 不随公开仓库分发。
 * 本文件仅展示数据结构，供你了解格式 / 自行生成时对照。
 *
 * 生成真实数据：在项目根目录运行  python tools/refresh-daily-live.py
 * 生成后会在 utils/ 下产出 local-images.js（已被 .gitignore 忽略，不会误提交）。
 *
 * 缺少本文件时数据层会自动降级为纯实时拉取，小程序仍可正常编译运行，
 * 只是无网络 / 无合法域名时首页没有离线图片兜底。 */

module.exports = {
  /* key 为必应图片 ID，value 为 data:image/jpeg;base64,... 字符串 */
  WALLPAPERS: {
    // 'OBTQ.BTxxxxx': 'data:image/jpeg;base64,/9j/4AAQ...'
  },
  /* 分类封面：key 为分类 ID */
  COVERS: {
    // 'nz': 'data:image/jpeg;base64,/9j/4AAQ...'
  }
};
