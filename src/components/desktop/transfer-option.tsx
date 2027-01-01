'use client';

import { useState } from 'react';
import { ArrowLeftRight, ChevronRight } from 'lucide-react';
import { usePennywise } from '@/context/pennywise-context';
import { TransferMoneySheet } from '@/components/accounts/transfer-money-sheet';
import { MobileBottomSheet } from '@/components/ui/pw-icon';

export function TransferOption({onClose}: {onClose: () => void}) {
  const { accounts, setActiveTab } = usePennywise();
  const [choosing, setChoosing] = useState(false);
  const [sourceId, setSourceId] = useState('');
  const source = accounts.find(account => account.id === sourceId);
  function close() {
    setSourceId('');
    setChoosing(false);
    onClose();
  }
  return <>
    <button className="desk-transfer" onClick={() => setChoosing(true)}>
      <i><ArrowLeftRight size={20}/></i>
      <span>Transfer money<small>Move funds between your accounts.</small></span>
      <ChevronRight size={18}/>
    </button>
    <MobileBottomSheet isOpen={choosing && !source} onClose={() => setChoosing(false)} title="Transfer from">
      {accounts.length < 2 ? <>
        <p>Transfers require two accounts.</p>
        <button className="desk-transfer" onClick={() => { close(); setActiveTab('accounts'); }}>Open accounts <ChevronRight size={17}/></button>
      </> : accounts.map(account =>
        <button key={account.id} className="desk-transfer" onClick={() => setSourceId(account.id)}>
          <span>{account.name}</span><ChevronRight size={17}/>
        </button>)}
    </MobileBottomSheet>
    <TransferMoneySheet isOpen={Boolean(source)} sourceAccount={source ?? null} onClose={close}/>
  </>;
}
