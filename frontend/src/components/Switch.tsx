import type { ReactNode } from 'react';

interface Props {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}

/**
 * Interruptor liga/desliga (texto à esquerda, chave à direita). É um checkbox com
 * `role="switch"` e visual de chave: teclado e leitor de tela continuam funcionando.
 */
export function Switch({ checked, onChange, children }: Props) {
  return (
    <label className="switch-row">
      <span>{children}</span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}
