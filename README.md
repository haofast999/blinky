# Blinky

A Chrome extension that helps screen users reduce eye strain through real-time blink detection.

When people focus on a screen, they blink less often and less completely. Blinky watches your blinks through the webcam, keeps track of an "Ocular Debt" score, and gently nudges you to take a deep blink before your eyes get tired.

![The page blurs after staring too long, then clears with confetti after one hard blink. Demo mode, sped up.](docs/demo.gif)

## What's new in version 2

- **New interface**: a glass panel with a live eye that opens, closes and sparkles with your own blinks.
- **Rebuilt blink detection**: learns your light and hard blinks separately, follows changes in posture, and is designed to ignore head movement and brief glare on glasses.
- **Reminder and reward are now separate**: one effect tells you to blink, another thanks you after you respond.
- **Test page**: compares detected blinks with a human count. Open it from the extension's **Options**.

## How it works

**1. Personal calibration**
Every person's eyes are different, so a single fixed threshold misreads blinks. Before starting, each user completes four short recordings:

| Step | What you do | What Blinky learns |
|---|---|---|
| Eyes open | Look at the screen for 3 seconds | Your normal eye openness |
| Light blink | Blink lightly at each of 5 beeps | How small your everyday blinks are |
| Hard blink | Blink hard 3 times | How a full, deliberate blink looks |
| Natural blink | Work as usual for 30 seconds | Your baseline blink rate |

**2. The Ocular Debt model**
- Debt slowly builds up while your eyes stay open (full in about 8 minutes). No reminder appears in the first 60 seconds.
- A hard, complete blink repays 40 points, so two or three hard blinks clear it.
- Light blinks repay very little, because they do not properly refresh the tear film.

**3. Reminder and reward**
- **Reminder** (Fade or Blur): when debt passes 80, the page changes for about 2 seconds, repeating every 15 seconds until you blink hard.
- **Reward** (Confetti, Ring or off): plays once when you respond to a reminder. Ignoring it earns nothing.

![The Ring reward sweeping across the page](docs/reward.png)

**4. Data export**
Each session logs blinks, debt over time and alerts, and can be exported as CSV for analysis.

## Results (version 1)

In a within-subject pilot with five participants (intervention off vs on), the deep blink rate rose from **0.22 to 0.61 per minute** (complete session logs from four participants; one log was lost). All five found the cue non-intrusive.

Version 2 changed the detection algorithm, so its numbers should not be compared with these. It has not been through a participant study yet, and accuracy with glasses still needs testing.

## Built with AI

I designed the interaction model, calibration flow and intervention logic, and used **Claude** as an AI coding tool to implement them. My role covered defining requirements, reviewing and debugging the generated code, and testing with real users. A key example: the first version used one fixed blink threshold, which kept misreading blinks across different people. I redesigned the flow around personal calibration to fix this.

## Tech

- JavaScript, Chrome Extension (Manifest V3)
- [ml5.js](https://ml5js.org/) FaceMesh for face and eye landmark detection
- [p5.js](https://p5js.org/) for camera input and timing
- Canvas and CSS for the interface and effects
- Eye Aspect Ratio (EAR) for blink detection

## Try it

1. Download this repository (**Code** > **Download ZIP**) and unzip it.
2. Open `chrome://extensions` in Chrome and turn on **Developer mode**.
3. Click **Load unpacked** and select the unzipped folder.
4. Refresh any web page, press **+** on the Blinky bar in the top right corner, allow camera access and follow the calibration steps.

Camera data is processed locally in your browser and is never uploaded. An internet connection is needed the first time, to download the face model.

Font: [Nico Moji](https://fonts.google.com/specimen/Nico+Moji), SIL Open Font License (see `fonts/OFL.txt`).

## Author

Haoyue Si, MSc/MA Innovation Design Engineering, Imperial College London & Royal College of Art

- Website: [haoyuesidesign.com](https://haoyuesidesign.com/)
- LinkedIn: [linkedin.com/in/haoyuesi](https://www.linkedin.com/in/haoyuesi)
