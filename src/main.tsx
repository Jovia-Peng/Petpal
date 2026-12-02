import './assets/styles/global.css'
import { createRoot } from 'react-dom/client'
import './index.css'
import './assets/styles/font.css'
import './styles/login.css'
import './styles/mobile-fix.css'
import App from './App'
import { startAutoSync } from './lib/autoSync'
import { ensureDemoSession } from './utils/userStore'
import { seedDemoPets } from './utils/petStore'

// 配了 Supabase 才启动；没配时这个调用等于空转，前端照旧走 localStorage
startAutoSync()

// 演示站默认直接进首页：无登录态时自动用演示账号登录，?auth=1 才走注册 / 登录页。
// 必须先建演示会话，seedDemoPets 才落在 demo 账号自己的数据下。
const entryParams = new URLSearchParams(window.location.search)
if (entryParams.get('auth') !== '1') {
  if (ensureDemoSession()) seedDemoPets()
}

createRoot(document.getElementById('root')!).render(
    <App />
)
