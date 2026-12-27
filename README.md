# Media Downloader — Reels, X & YouTube (1 Clique)

Extensão para Google Chrome (Manifest V3) para baixar vídeos visíveis na sua tela com apenas **um clique** em:

- **Instagram** (`instagram.com`) — Reels, feed e posts com vídeo
- **X.com / Twitter** (`x.com`, `twitter.com`) — vídeos na timeline e em `/status/...`
- **YouTube** (`youtube.com`) — vídeos normais (`/watch`, `/live`) e **Shorts** (`/shorts/...`)

## Como instalar (ou atualizar) no Google Chrome

1. Abra o Google Chrome e acesse: `chrome://extensions`
2. Ative o **Modo do desenvolvedor** (canto superior direito).
3. Se for a primeira instalação: clique em **Carregar sem compactação** e selecione a pasta `insta-reels-downloader`.
4. Se já estava instalada: clique no ícone de **Recarregar** (seta circular) no cartão da extensão.
5. Recarregue as abas abertas do Instagram, X.com ou YouTube com `F5`.

## Pastas de destino

Os arquivos são salvos automaticamente dentro de `Downloads/`:
- `Downloads/Instagram_Reels/`
- `Downloads/X_Videos/`
- `Downloads/YouTube_Videos/`
- `Downloads/YouTube_Shorts/`

## Como usar

- Clique no botão flutuante **Baixar** sobre o vídeo na tela, **ou**
- Clique no ícone da extensão (no YouTube, quando houver múltiplos formatos diretos disponíveis, você também pode escolher qualidade ou áudio antes de baixar), **ou**
- Pressione o atalho `Alt + Shift + D`.

## Observação técnica sobre o YouTube

- Quando o YouTube fornece URLs diretas no player (`streamingData.formats` / `adaptiveFormats`), o download acontece direto no navegador.
- Em vídeos onde o YouTube cifra a URL (`signatureCipher`) ou para baixar em 1080p/4K com merge de vídeo + áudio, o Chrome não consegue decifrar/mesclar sozinho sem ferramenta externa. Nesses casos, o popup exibe o botão **Copiar comando yt-dlp (HD / merge)** já pronto com o link do vídeo.
