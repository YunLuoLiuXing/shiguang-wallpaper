/* 全应用唯一的云服务客户端：鉴权、数据库共用同一实例。 */
const { createMiniProgramWorkBuddyCloud } = require('@tencent-ai/workbuddy-cloud-sdk/miniprogram');
const { createDiagnosticWx } = require('./workbuddy-cloud-diagnostics');
const { endpoint, publishableKey, workBuddyOAuthClientId } = require('./public-config');

const cloud = createMiniProgramWorkBuddyCloud({
  endpoint: endpoint,
  publishableKey: publishableKey,
  workBuddyOAuthClientId: workBuddyOAuthClientId,
  wx: createDiagnosticWx(wx)
});

module.exports = { cloud };
