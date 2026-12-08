import { onRequest as __api___path___js_onRequest } from "/home/claude/maksudova.com/functions/api/[[path]].js"
import { onRequest as ___middleware_js_onRequest } from "/home/claude/maksudova.com/functions/_middleware.js"

export const routes = [
    {
      routePath: "/api/:path*",
      mountPath: "/api",
      method: "",
      middlewares: [],
      modules: [__api___path___js_onRequest],
    },
  {
      routePath: "/",
      mountPath: "/",
      method: "",
      middlewares: [___middleware_js_onRequest],
      modules: [],
    },
  ]