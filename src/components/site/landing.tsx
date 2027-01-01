import Link from 'next/link';
import { ArrowRight, ArrowUpRight, ArrowLeftRight, ChartPie, Check, ChevronDown, Coffee, Plane, ScanLine, Smartphone, Sparkles, Wallet, Zap } from 'lucide-react';
import { Preview } from './preview';
import { SiteFrame } from './frame';

const questions = [
  ['Do I need the Android app?', 'You can use PennyWise in your browser on mobile or desktop. The Android app is optional. Use the same account on both to sync your records.'],
  ['Do I need a Gemini API key?', 'Only for receipt scanning and AI chat. You can track spending, plan bills and set goals without a key. Google may charge for Gemini usage.'],
  ['Where is my financial data stored?', 'PennyWise syncs your records with Supabase and keeps a local copy for offline viewing. If you choose to use AI features, your receipt image or relevant financial information is sent to Google for processing.'],
  ['How do I update the Android app?', 'Visit the install page and download the latest signed APK. Open it on your phone and choose Update. If Android reports a signature conflict, stop and check which version you have installed.'],
];

export function Landing() {
  return <SiteFrame>
    <section className="pw-wrap pw-hero">
      <div className="pw-intro">
        <div className="pw-tag"><span/>Personal finance for Android &amp; web</div>
        <h1>Your money,<br/>made <em>simple.<svg viewBox="0 0 271 25" preserveAspectRatio="none" aria-hidden>
          <path d="M5 19Q102 -1 265 12Q149 8 24 21" fill="none" stroke="#c9f13a" strokeWidth="8" strokeLinecap="round"/>
        </svg></em></h1>
        <p>Track spending, scan receipts and save for the things you love. See where every rupee goes with PennyWise.</p>
        <div className="pw-links">
          <Link href="/signup" className="pw-button">Get started <ArrowRight size={19}/></Link>
          <Link href="/install" className="pw-button pw-outline"><Smartphone size={18}/> Get the Android app</Link>
        </div>
      </div>
      <Preview/>
    </section>
    <section className="pw-features" id="features">
      <div className="pw-wrap">
        <div className="pw-label"><Sparkles size={17}/> Features</div>
        <h2>See the bigger picture.</h2>
        <div className="pw-cards">
          <article>
            <div className="pw-illustration pw-slip" aria-hidden><div><Coffee size={22}/><b>Corner Café</b><span>Lunch <strong>₹320</strong></span><span>Cold brew <strong>₹180</strong></span><span>Total <strong>₹500</strong></span></div><i><ScanLine size={26}/></i></div>
            <h3>Scan a receipt</h3><p>Take a photo and let Gemini fill in the details. Check the amount and category before you save.</p>
          </article>
          <article>
            <div className="pw-illustration pw-dates" aria-hidden><div>{['M','T','W','T','F'].map((day,i)=><span key={i}>{day}<b>{12+i}</b></span>)}</div><div><Zap size={19} />Electricity bill<b>₹1,240</b></div></div>
            <h3>Get ahead of bills</h3><p>See subscriptions and recurring expenses on one calendar so you know what’s due next.</p>
          </article>
          <article>
            <div className="pw-illustration pw-goal" aria-hidden><div><Plane size={24}/><b>Goa trip</b><strong>75%</strong><span/><small>₹15,000 of ₹20,000</small></div></div>
            <h3>Save for a goal</h3><p>Set a target, add money when you can or schedule contributions. See how much you have left to save.</p>
          </article>
        </div>
        <div className="pw-highlights">
          <div><ArrowLeftRight/><h3>Track transfers</h3><p>Move money between accounts without counting it as spending.</p></div>
          <div><ChartPie/><h3>Compare months</h3><p>See which categories take the biggest share of your budget.</p></div>
          <div><Sparkles/><h3>Ask PennyWise</h3><p>Use your Gemini key to ask questions about your recent spending.</p></div>
        </div>
      </div>
    </section>
    <section className="pw-wrap pw-how" id="how">
      <div><div className="pw-label"><Wallet size={17}/> How it works</div><h2>Start with your<br/>first expense.</h2><Link href="/signup" className="pw-button">Create an account <ArrowRight size={18}/></Link></div>
      <ol>{[['Add an account','Choose cash, a bank account or a wallet and enter your opening balance.'],['Record a purchase','Enter the amount and pick a category, or use a receipt photo.'],['Review your month','Check your balance and spending trends on your dashboard.']].map(([title,text],i)=>
        <li key={title}><span>0{i+1}</span><div><h3>{title}</h3><p>{text}</p></div></li>)}</ol>
    </section>
    <section className="pw-wrap pw-faq" id="faq">
      <div><div className="pw-label"><Check size={17}/> FAQ</div><h2>Before you start.</h2></div>
      <div>{questions.map(([question,answer])=><details key={question}><summary>{question}<ChevronDown size={20}/></summary><p>{answer}</p></details>)}</div>
    </section>
    <section className="pw-wrap pw-last"><h2>Take PennyWise with you.</h2><Link href="/install" className="pw-button">Install for Android <ArrowUpRight size={18}/></Link></section>
  </SiteFrame>;
}
