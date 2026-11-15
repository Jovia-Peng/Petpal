import './assets/styles/global.css'
import { createRoot } from 'react-dom/client'
import './index.css'
import './assets/styles/font.css'
import './styles/login.css'
import './styles/mobile-fix.css'
import App from './App'
import { startAutoSync } from './lib/autoSync'

// 配了 Supabase 才启动；没配时这个调用等于空转，前端照旧走 localStorage
startAutoSync()

createRoot(document.getElementById('root')!).render(
    <App />
)
