import { useEffect, useRef } from 'react'
import { apiUrl } from '../lib/api'
import logoUrl from '../assets/visitor-logo-escura.png'
import estilosCss from '../faturamento/estilos.css?raw'
import folhaCss from '../faturamento/folha.css?raw'
import { criarApiFaturamento } from '../faturamento/api.mjs'
import { montarFaturamento, type FaturamentoMontado, type FaturamentoPage } from '../faturamento/faturamentoApp.mjs'

type Props = {
  page: FaturamentoPage
  /** Muda a cada clique no menu, mesmo quando a tela escolhida é a atual (ex.: "Novo relatório" de novo). */
  navegacao: number
  onPageChange: (page: FaturamentoPage) => void
  currentUsername: string
}

function salvarArquivo(nome: string, dados: BlobPart, tipo: string) {
  const url = URL.createObjectURL(new Blob([dados], { type: tipo }))
  const link = document.createElement('a')
  link.href = url
  link.download = nome
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

const libs = {
  xlsx: () => import('xlsx'),
  pdf: async () => {
    const [{ jsPDF }, { default: html2canvas }] = await Promise.all([import('jspdf'), import('html2canvas')])
    return { jsPDF, html2canvas }
  },
}

export default function FaturamentoVisitorTool({ page, navegacao, onPageChange, currentUsername }: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const montadoRef = useRef<FaturamentoMontado | null>(null)
  const mudarTelaRef = useRef(onPageChange)

  useEffect(() => { mudarTelaRef.current = onPageChange }, [onPageChange])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
    const estilo = document.createElement('style')
    estilo.textContent = `${estilosCss}\n${folhaCss}`
    root.replaceChildren(estilo)
    montadoRef.current = montarFaturamento(root, {
      api: criarApiFaturamento({
        apiUrl,
        cabecalhos: () => ({ 'x-user': currentUsername }),
      }),
      logo: new URL(logoUrl, document.baseURI).href,
      folhaCss,
      usuario: currentUsername,
      libs,
      salvarArquivo,
      aoMudarTela: (tela) => mudarTelaRef.current(tela),
    })
    return () => {
      montadoRef.current?.encerrar()
      montadoRef.current = null
      root.replaceChildren()
    }
  }, [currentUsername])

  // navegacao = clique no menu; mudanças de tela feitas dentro da rotina só atualizam o menu.
  const pageRef = useRef(page)
  useEffect(() => { pageRef.current = page }, [page])
  useEffect(() => { montadoRef.current?.navegar(pageRef.current) }, [navegacao, currentUsername])

  return <div ref={hostRef} className="faturamento-visitor" />
}
