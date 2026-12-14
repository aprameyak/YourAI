# YourAI Directions

## Prerequisites

- [Node.js](https://nodejs.org) (LTS recommended)  
- [Ollama](https://ollama.com/download) (for local LLM inference)  
  - Start Ollama:
    - macOS: `brew services start ollama`, or open the Ollama app
    - Windows: open the Ollama app from the Start menu or the system tray, or run `ollama serve` in a terminal
    - Linux: `ollama serve`
  - Download a model (e.g., llama3):  
    ```bash
    ollama pull llama3
    ```

## Installation

Clone this repository:  
   ```bash
   git clone https://github.com/aprameyak/yourai.git
   cd yourai
npm install
npm start

## Managing Local Models

List the models already installed:

```bash
ollama list
```

Pull another model:

```bash
ollama pull mistral
```

YourAI talks to the local Ollama server from `index.js`. The model menu in the window calls `setModel` through `preload.js`, and chat requests use the model that is currently selected.

