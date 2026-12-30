import type { ApiFaturamento } from './api.mjs'

export type FaturamentoPage = 'historico' | 'editor' | 'faturar' | 'repasses' | 'fechamentos' | 'clientes' | 'modelos'

export type FaturamentoMontado = { navegar(tela: FaturamentoPage): void; encerrar(): void }

export declare const VIEWS: readonly FaturamentoPage[]
export declare function montarFaturamento(root: ShadowRoot, opcoes: {
  api: ApiFaturamento
  logo: string
  folhaCss: string
  usuario: string
  libs: { xlsx: () => Promise<unknown>; pdf: () => Promise<{ jsPDF: unknown; html2canvas: unknown }> }
  salvarArquivo: (nome: string, dados: BlobPart, tipo: string) => void
  aoMudarTela: (tela: FaturamentoPage) => void
}): FaturamentoMontado
