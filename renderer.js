const { ipcRenderer } = require('electron');
const { createClient } = require('@deepgram/sdk');
const Groq = require('groq-sdk');
const { loadConfig } = require('./configLoader');

const config = loadConfig();

const deepgram = createClient(config.deepgram_key);
const groq = config.grok_key
  ? new Groq({ apiKey: config.grok_key, dangerouslyAllowBrowser: true })
  : null;

let mediaRecorder;
let deepgramWebsocket = null;
let currentTranscript = '';
let isRecording = false;

async function setupMicrophone() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  return stream;
}

async function startRecording() {
  if (isRecording) return;
  if (!config.deepgram_key || config.deepgram_key === 'PASTE_DEEPGRAM_KEY_HERE') {
    console.error('Deepgram key is missing. Update config.json or configLoader.js.');
    return;
  }

  isRecording = true;
  currentTranscript = '';
  
  const stream = await setupMicrophone();
  
  deepgramWebsocket = deepgram.listen.live({
    model: 'nova-2',
    language: 'en',
    smart_format: true
  });

  deepgramWebsocket.on('open', () => {
    console.log('Deepgram connection opened');
    mediaRecorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
    mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0 && deepgramWebsocket.getReadyState() === 1) {
        deepgramWebsocket.send(e.data);
      }
    };
    mediaRecorder.start(250); // Send audio chunks every 250ms
  });

  deepgramWebsocket.on('Results', (data) => {
    const transcript = data.channel.alternatives[0].transcript;
    if (transcript && data.is_final) {
      currentTranscript += transcript + ' ';
    }
  });

  deepgramWebsocket.on('error', (e) => console.error(e));
}

async function stopRecording() {
  if (!isRecording) return;
  isRecording = false;

  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    mediaRecorder.stop();
  }
  
  if (deepgramWebsocket) {
    deepgramWebsocket.finish();
  }

  // Allow Deepgram to finish processing
  setTimeout(async () => {
    let finalTranscript = currentTranscript.trim();
    console.log('Raw Transcript: ', finalTranscript);
    
    if (finalTranscript.length > 0) {
      if (groq) {
        finalTranscript = await postProcessGroq(finalTranscript);
      }
      
      // Send back to main process to inject
      ipcRenderer.send('inject-text', finalTranscript);
    }
  }, 1000);
}

async function postProcessGroq(text) {
  try {
    const completion = await groq.chat.completions.create({
      messages: [
        {
          role: "system",
          content: "You are an assistant that fixes spelling and grammar of dictation text. Return ONLY the corrected text. Do not add any conversational elements or quotes."
        },
        {
          role: "user",
          content: text
        }
      ],
      model: "llama3-8b-8192", // Fast model for text correction
    });

    return completion.choices[0]?.message?.content || text;
  } catch (err) {
    console.error('Groq error:', err);
    return text;
  }
}

ipcRenderer.on('start-recording', () => {
  startRecording();
});

ipcRenderer.on('stop-recording', () => {
  stopRecording();
});
