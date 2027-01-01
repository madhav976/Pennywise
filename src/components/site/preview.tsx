import {
  ArrowDownLeft, ArrowUpRight, BatteryFull, Bell, ChartNoAxesCombined, Check, ChevronDown, Coffee,
  Ellipsis, House, Landmark, List, Plane, Plus, ScanLine, ShoppingBag, Signal, Sparkles, Wallet, Wifi,
} from 'lucide-react';

// All figures in this decorative preview are examples. No account data is loaded.
export function Preview() {
  return <figure className="pw-art" role="img" aria-label="Sample PennyWise dashboard showing a balance of ₹38,450, recent purchases and a Goa trip savings goal.">
    <div className="pw-stage" aria-hidden="true">
      <div className="pw-sun" />
      <svg className="pw-orbit" viewBox="0 0 600 640" fill="none">
        <ellipse cx="300" cy="320" rx="304" ry="149" transform="rotate(-34 300 320)" stroke="#728450" strokeOpacity=".6" strokeDasharray="4 6"/>
        <g fill="#1b2119"><path d="M490 94q2 24 23 25-21 1-23 25-2-24-23-25 21-1 23-25Z"/><path d="M518 85q1 12 12 13-11 1-12 13-1-12-12-13 11-1 12-13Z"/></g>
        <path d="m89 477-13 20m31-13-1 22m-32-46-24 8" stroke="#20241c" strokeWidth="5" strokeLinecap="round"/>
        <circle cx="51" cy="334" r="6" fill="#21261b"/><circle cx="540" cy="257" r="8" fill="none" stroke="#20241c" strokeWidth="2"/>
      </svg>
      <div className="pw-phone">
        <div className="pw-status"><b>9:41</b><i/><Signal size={13}/><Wifi size={13}/><BatteryFull size={16}/></div>
        <div className="pw-phone-brand"><Sparkles size={18}/> PennyWise <Bell size={16}/></div>
        <div className="pw-balance">
          <div><Landmark size={14}/> Total Available Balance <ChevronDown size={13}/></div>
          <strong>₹38,450<span>.00</span></strong>
          <section><div>Expenses <ArrowUpRight size={13}/><b>₹11,550</b></div><div>Income <ArrowDownLeft size={13}/><b>₹50,000</b></div></section>
        </div>
        <div className="pw-graph">
          <div>Spending <small>This month <ChevronDown size={11}/></small></div>
          <svg viewBox="0 0 240 92" fill="none">
            <defs><linearGradient id="pw-area" x2="0" y2="1"><stop stopColor="#C3EA41"/><stop offset="1" stopColor="#E8F792" stopOpacity=".08"/></linearGradient>
              <path id="pw-line" d="M0 73 C12 73 12 58 25 58 S45 68 56 65 S73 37 86 37 S102 54 119 50 S134 23 149 25 S159 43 178 37 S201 10 211 10 S228 25 240 16" />
            </defs>
            <path d="M0 11H240 M0 43H240 M0 75H240" stroke="#dfe5d9" strokeDasharray="3 5"/>
            <path d="M0 73 C12 73 12 58 25 58 S45 68 56 65 S73 37 86 37 S102 54 119 50 S134 23 149 25 S159 43 178 37 S201 10 211 10 S228 25 240 16 V92H0Z" fill="url(#pw-area)"/>
            <use href="#pw-line" stroke="#242921" strokeWidth="2.4" strokeLinecap="round"/>
            <circle cx="211" cy="10" r="5" fill="#DFFF52" stroke="#191B19" strokeWidth="2"/>
          </svg>
          <section><span>01</span><span>07</span><span>14</span><span>21</span><span>28</span></section>
        </div>
        <div className="pw-recent">Recent transactions <Ellipsis size={15}/></div>
        <div className="pw-row"><span><Coffee size={16}/></span> Coffee <b>−₹180</b></div>
        <div className="pw-row"><span><ShoppingBag size={16}/></span> Groceries <b>−₹850</b></div>
        <div className="pw-dock"><House/><List/><b><Plus/></b><Wallet/><ChartNoAxesCombined/></div>
      </div>
      <div className="pw-float pw-scan"><span><ScanLine/></span><div>Receipt scanned<b>Groceries · ₹850</b></div><Check size={18}/></div>
      <div className="pw-float pw-trip"><span><Plane/></span><div>Goa trip<b>75% saved</b></div><i/></div>
    </div>
  </figure>;
}
