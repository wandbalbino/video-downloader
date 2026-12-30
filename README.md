# Media Downloader — Reels, X & YouTube (1 Clique)

Extensão para Google Chrome (Manifest V3) para baixar vídeos visíveis na sua tela com apenas **um clique** em:

- **Instagram** (`instagram.com`) — Reels, feed e posts com vídeo
- **X.com / Twitter** (`x.com`, `twitter.com`) — vídeos na timeline e em `/status/...`
- **YouTube** (`youtube.com`) — vídeos normais (`/watch`, `/live`) e **Shorts** (`/shorts/...`)

---

## Como instalar (ou atualizar) no Google Chrome

1. Abra o Google Chrome e acesse: `chrome://extensions`
2. Ative o **Modo do desenvolvedor** (canto superior direito).
3. Se for a primeira instalação: clique em **Carregar sem compactação** e selecione a pasta `insta-reels-downloader`.
4. Se já estava instalada: clique no ícone de **Recarregar** (seta circular) no cartão da extensão.
5. Recarregue as abas abertas do Instagram, X.com ou YouTube com `F5`.

---

## Como usar (1 clique)

- Clique no botão flutuante **Baixar** sobre o vídeo na tela, **ou**
- Clique no ícone da extensão (no YouTube, quando houver múltiplos formatos diretos disponíveis, você também pode escolher qualidade ou áudio antes de baixar), **ou**
- Pressione o atalho `Alt + Shift + D`.

### Pastas de destino

Os arquivos baixados direto pela extensão são salvos automaticamente dentro de `Downloads/`:
- `Downloads/Instagram_Reels/`
- `Downloads/X_Videos/`
- `Downloads/YouTube_Videos/`
- `Downloads/YouTube_Shorts/`

---

## Download em HD no YouTube (via PowerShell + `yt-dlp`)

No **Instagram** e no **X.com**, a extensão geralmente baixa na maior qualidade (vídeo + áudio juntos) direto no navegador.

No **YouTube**, para vídeos em **1080p / 4K com vídeo + áudio juntos** (ou quando o YouTube protege a URL com `signatureCipher`), o Chrome não consegue decifrar e mesclar as faixas sozinho. Nesses casos, a extensão oferece no popup o botão **Copiar comando yt-dlp (HD / merge)**.

### 1. Instalar o `yt-dlp` e o `FFmpeg` (apenas uma vez)

1. Abra o **Menu Iniciar**, digite **PowerShell** e abra-o (não precisa abrir como Administrador).
2. Execute o comando abaixo:

```powershell
winget install --id yt-dlp.yt-dlp -e; winget install --id Gyan.FFmpeg -e
```

3. Se aparecer alguma confirmação de termos, digite `Y` (ou `S`) e pressione **Enter**.
   - **yt-dlp:** baixa o vídeo e o áudio em qualidade máxima.
   - **FFmpeg:** junta vídeo HD + áudio em um único arquivo `.mp4`.
4. **Feche o PowerShell e abra uma nova janela** para que o Windows reconheça os programas instalados.
5. Teste a instalação:

```powershell
yt-dlp --version
ffmpeg -version
```

Se aparecer o número da versão dos dois, está tudo pronto.

#### Alternativa caso o `winget` não esteja disponível
- Via Python (`pip`):
  ```powershell
  pip install -U yt-dlp
  ```
- Ou baixe o executável `yt-dlp.exe` em https://github.com/yt-dlp/yt-dlp/releases/latest, coloque na pasta `Downloads` e use `.\yt-dlp.exe` no lugar de `yt-dlp`.

### 2. Como usar o comando copiado pela extensão

1. No YouTube (vídeo normal ou Short), clique no ícone da extensão e depois em **Copiar comando yt-dlp (HD / merge)**.
2. Abra o **PowerShell** (de preferência **sem** modo Administrador, para não salvar vídeos em `C:\WINDOWS\system32`).
3. Entre na pasta `Downloads` (ou na pasta onde deseja salvar):

```powershell
cd "$env:USERPROFILE\Downloads"
```

4. Cole o comando copiado (`Ctrl + V` ou clique com o botão direito) e pressione **Enter**:

```powershell
yt-dlp -f "bv*+ba/b" --merge-output-format mp4 "https://www.youtube.com/watch?v=ID_DO_VIDEO"
```

*(Para Shorts, o link copiado será no formato `https://www.youtube.com/shorts/ID_DO_SHORT`.)*

### Dicas úteis de qualidade

- **Limitar até 1080p** (evita arquivos 4K muito pesados):
  ```powershell
  yt-dlp -f "bv*[height<=1080]+ba/b" --merge-output-format mp4 "URL_DO_VIDEO"
  ```
- **Limitar até 720p**:
  ```powershell
  yt-dlp -f "bv*[height<=720]+ba/b" --merge-output-format mp4 "URL_DO_VIDEO"
  ```
- **Baixar apenas o áudio em MP3**:
  ```powershell
  yt-dlp -x --audio-format mp3 "URL_DO_VIDEO"
  ```
- **Atualizar o `yt-dlp`** (se algum vídeo parar de baixar no futuro):
  ```powershell
  yt-dlp -U
  ```

### Solução de problemas

- **Erro `O termo 'yt-dlp' não é reconhecido...`**: significa que o `yt-dlp` ainda não foi instalado ou o PowerShell não foi fechado e reaberto após a instalação. Repita o passo 1 acima.
- **Vídeo baixou sem áudio ou em arquivos separados**: confirme que o `FFmpeg` está instalado executando `ffmpeg -version` em um novo PowerShell.
- **Evite `C:\WINDOWS\system32>`**: sempre mude para `$env:USERPROFILE\Downloads` (ou abra o PowerShell normalmente, sem "Executar como administrador") antes de baixar.
