import 'dotenv/config';

/**
 * 服务端配置 —— 密钥只存在于服务端环境变量，绝不发给前端。
 */
export const config = {
  port: Number(process.env.PORT || 5178),
  logLevel: process.env.LOG_LEVEL || 'info',

  /** 高德 Web 服务 Key（路线/行政区/距离），可选，缺省则 mock 模式 */
  amapWebKey: process.env.AMAP_WEB_KEY || '',

  /** 高德 JS API v2 Key（前端地图使用） */
  amapJsKey: process.env.AMAP_JS_KEY || '',

  /** 高德 JS API 安全密钥 securityJsCode —— 仅服务端持有，经 /_AMapService 代理注入 */
  amapJsSecurityCode: process.env.AMAP_JS_SECURITY_CODE || '',

  /** 高德 Web 服务主机 */
  amapHost: process.env.AMAP_HOST || 'https://restapi.amap.com',

  /** 是否 mock 模式：Web Key 为空即自动开启 */
  get isMock() {
    return !this.amapWebKey;
  },
} as const;

export function isMockMode(): boolean {
  return config.isMock;
}
