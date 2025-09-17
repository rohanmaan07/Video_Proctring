// client/src/components/InterviewScreen.jsx

import React, { useRef, useEffect, useState } from 'react';
import axios from 'axios';
import * as tf from '@tensorflow/tfjs';
import * as cocoSsd from '@tensorflow-models/coco-ssd';
import { FaceMesh } from '@mediapipe/face_mesh';

// --- NEW HELPER FUNCTION FOR GAZE DETECTION ---
// This is a simple logic. It checks if the nose is too far to one side
// compared to the center of the face (approximated by ears).
const checkGaze = (landmarks) => {
  // Key landmarks for horizontal pose
  const leftEar = landmarks[234];
  const rightEar = landmarks[454];
  const nose = landmarks[1];

  if (!leftEar || !rightEar || !nose) return false;

  // Calculate a ratio.
  // 0.5 = center, < 0.3 = looking left, > 0.7 = looking right
  // This is a rough estimation and needs tuning.
  const faceSpan = rightEar.x - leftEar.x;
  const noseToLeft = nose.x - leftEar.x;
  const poseRatio = noseToLeft / faceSpan;

  // You'll need to fine-tune these thresholds
  if (poseRatio < 0.3 || poseRatio > 0.7) {
    return true; // User is looking away
  }
  return false; // User is looking center
};
// ---------------------------------------------


const InterviewScreen = () => {
  const videoRef = useRef(null);
  const [status, setStatus] = useState('Initializing...');
  const [faceMeshModel, setFaceMeshModel] = useState(null);
  const [objectModel, setObjectModel] = useState(null);
  const [events, setEvents] = useState([]);

  // Timers
  const noFaceTimer = useRef(null);
  const lookingAwayTimer = useRef(null);
  
  // --- NEW STATE FOR MULTI-FACE DEBOUNCING ---
  const [multiFaceFlagged, setMultiFaceFlagged] = useState(false);
  // -------------------------------------------
  
  // --- NEW REFS FOR VIDEO RECORDING --- 
  const mediaRecorderRef = useRef(null);
  const recordedChunksRef = useRef([]);
  // --------------------------------------

  // FUNCTION: Flag Event
  const flagEvent = (eventType) => {
    console.log("FLAGGING EVENT:", eventType);
    const newEvent = { time: new Date().toLocaleTimeString(), event: eventType };
    setEvents(prevEvents => [newEvent, ...prevEvents]);

    // !! PHASE 4 TODO: Backend API ko call karein
    // axios.post('/api/log', { eventType: eventType, candidateName: 'TestUser' })
    //   .catch(err => console.error("Error logging event:", err));
  };

  // FUNCTION: Load Models
  const loadModels = async () => {
    setStatus('Loading CV Models...');
    try {
      // 1. COCO-SSD (Object Detection) [cite: 19]
      await tf.ready();
      const loadedObjectModel = await cocoSsd.load();
      setObjectModel(loadedObjectModel);
      console.log('COCO-SSD Model Loaded');

      // 2. MediaPipe (Face Mesh) [cite: 13]
      const loadedFaceMeshModel = new FaceMesh({
        locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`,
      });
      loadedFaceMeshModel.setOptions({
        maxNumFaces: 5,
        refineLandmarks: true, 
        minDetectionConfidence: 0.5,
      });
      loadedFaceMeshModel.onResults(onFaceMeshResults);
      setFaceMeshModel(loadedFaceMeshModel);
      console.log('MediaPipe Face Mesh Model Loaded');

      setStatus('Models Loaded. Camera ON.');

    } catch (err) {
      console.error("Error loading models:", err);
      setStatus('ERROR: Could not load CV models.');
    }
  };

  // CALLBACK: MediaPipe Results
  const onFaceMeshResults = (results) => {
    const faces = results.multiFaceLandmarks;

    // --- REQUIREMENT 1: No Face Detected (>10s) --- [cite: 15]
    if (!faces || faces.length === 0) {
      if (!noFaceTimer.current) {
        noFaceTimer.current = setTimeout(() => {
          flagEvent('NO_FACE_DETECTED (10s)');
          noFaceTimer.current = null; 
        }, 10000); // 10 seconds
      }
    } else {
      if (noFaceTimer.current) {
        clearTimeout(noFaceTimer.current);
        noFaceTimer.current = null;
      }
    }

    // --- REQUIREMENT 3: Multiple Faces Detected --- 
    // (We flag immediately, but use state to prevent spamming)
    if (faces && faces.length > 1) {
      if (!multiFaceFlagged) {
        flagEvent('MULTIPLE_FACES_DETECTED');
        setMultiFaceFlagged(true); // Flag set
      }
    } else {
      if (multiFaceFlagged) {
        setMultiFaceFlagged(false); // Reset flag when only one face
      }
    }
    
    // --- REQUIREMENT 2: Looking Away (>5s) --- 
    // (Only check gaze if there is exactly one face)
    if (faces && faces.length === 1) {
      const landmarks = faces[0];
      const isLookingAway = checkGaze(landmarks);

      if (isLookingAway) {
        if (!lookingAwayTimer.current) {
          lookingAwayTimer.current = setTimeout(() => {
            flagEvent('LOOKING_AWAY (5s)');
            lookingAwayTimer.current = null;
          }, 5000); // 5 seconds
        }
      } else {
        if (lookingAwayTimer.current) {
          clearTimeout(lookingAwayTimer.current);
          lookingAwayTimer.current = null;
        }
      }
    } else {
      // Also reset gaze timer if no face or multiple faces
      if (lookingAwayTimer.current) {
        clearTimeout(lookingAwayTimer.current);
        lookingAwayTimer.current = null;
      }
    }
  };

  // CALLBACK: COCO-SSD Results
  const handleObjectDetections = (predictions) => {
    // --- REQUIREMENT 4: Item/Note Detection --- [cite: 19, 20, 21, 22]
    // Check for each class only once per detection loop
    const detectedClasses = new Set(predictions.map(p => p.class));

    if (detectedClasses.has('cell phone')) {
      flagEvent('PHONE_DETECTED');
    }
    if (detectedClasses.has('book')) {
      flagEvent('BOOK_DETECTED');
    }
    if (detectedClasses.has('laptop') || detectedClasses.has('tv')) {
      flagEvent('EXTRA_DEVICE_DETECTED');
    }
  };

  // USE EFFECT: Component load (Start Camera & Models)
  useEffect(() => {
    const startCameraAndLoadModels = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.onloadedmetadata = () => {
            loadModels(); // Camera ON hone ke baad models load karein
            
            // --- NEW: START VIDEO RECORDING --- 
            startRecording(stream);
            // ------------------------------------
          };
        }
      } catch (err) {
        console.error("Error accessing webcam:", err);
        setStatus('ERROR: Could not access camera.');
      }
    };

    startCameraAndLoadModels();
    
    // Cleanup on unmount
    return () => {
      stopRecording();
    }
  }, []); 


  // USE EFFECT: Detection Loops (Start after models are loaded)
  useEffect(() => {
    // MediaPipe Loop
    const faceDetectionInterval = setInterval(() => {
      if (faceMeshModel && videoRef.current && videoRef.current.readyState === 4) {
        faceMeshModel.send({ image: videoRef.current });
      }
    }, 500); // Check 2 times per second

    // COCO-SSD Loop
    const objectDetectionInterval = setInterval(async () => {
      if (objectModel && videoRef.current && videoRef.current.readyState === 4) {
        const predictions = await objectModel.detect(videoRef.current);
        handleObjectDetections(predictions);
      }
    }, 2000); // Check every 2 seconds

    return () => {
      clearInterval(faceDetectionInterval);
      clearInterval(objectDetectionInterval);
    };
  }, [faceMeshModel, objectModel]); 

  // --- NEW: VIDEO RECORDING FUNCTIONS --- 
  const startRecording = (stream) => {
    recordedChunksRef.current = []; // Clear old chunks
    mediaRecorderRef.current = new MediaRecorder(stream, { mimeType: 'video/webm' });

    mediaRecorderRef.current.ondataavailable = (event) => {
      if (event.data.size > 0) {
        recordedChunksRef.current.push(event.data);
      }
    };

    mediaRecorderRef.current.onstop = () => {
      // Video recording stops, create a blob
      const videoBlob = new Blob(recordedChunksRef.current, { type: 'video/webm' });
      const videoUrl = URL.createObjectURL(videoBlob);
      console.log('Video recording available at:', videoUrl);
      // TODO: Upload this 'videoBlob' to your backend server
    };

    mediaRecorderRef.current.start();
    console.log('Recording started');
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
      console.log('Recording stopped');
    }
  };
  // ------------------------------------

  // JSX (UI)
  return (
    <div className="min-h-screen bg-gray-900 text-white flex flex-col items-center justify-center p-6">
      <h1 className="text-3xl font-bold mb-6">Proctoring Interview Screen</h1>
      
      <div className="w-full max-w-3xl bg-gray-800 rounded-lg shadow-2xl overflow-hidden relative">
        <video 
          ref={videoRef} 
          autoPlay 
          muted 
          className="w-full h-auto"
        />
      </div>

      <div className="mt-4">
        <button 
          onClick={stopRecording}
          className="bg-red-500 hover:bg-red-700 text-white font-bold py-2 px-4 rounded"
        >
          Stop Interview & Save Recording
        </button>
      </div>

      <div className="mt-6 w-full max-w-3xl p-4 bg-gray-800 rounded-lg shadow-lg">
        <h2 className="text-xl font-semibold mb-2">Live Status</h2>
        <p className={`text-lg ${status.includes('ERROR') ? 'text-red-400' : 'text-green-400'}`}>
          {status}
        </p>
      </div>

      <div className="mt-4 w-full max-w-3xl p-4 bg-gray-700 rounded-lg shadow-lg" style={{ height: '200px', overflowY: 'auto' }}>
        <h3 className="text-lg font-semibold">Detected Events (Log):</h3>
        <ul className="mt-2 text-yellow-300">
          {events.length === 0 ? (
            <li className="text-gray-400">No events detected yet.</li>
          ) : (
            events.map((event, index) => (
              <li key={index}>
                <span className="font-bold">{event.time}</span>: {event.event}
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
};

export default InterviewScreen;