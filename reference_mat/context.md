# Closet Copilot — Project Context

## 1. Project Overview

**Closet Copilot** is a next-generation multimodal AI wardrobe assistant built for the Gemini Live Agent Challenge.  

It goes beyond simple text-in/text-out interactions by integrating:

- Real-time vision (live camera feed)
- Voice interaction (interruptible)
- Image understanding
- Structured inventory intelligence
- Outfit recommendation reasoning
- Shopping gap analysis
- Interleaved multimodal outputs

The system allows users to:

- Digitize their wardrobe using AI vision
- Get daily outfit recommendations based on weather and occasion
- Validate outfits using photos or live video
- Discover high-impact wardrobe purchases
- Interact naturally through voice while the system continuously “sees”

---

# 2. Hackathon Alignment

## Category Fit

Primary Category:
**Live Agents (Real-Time Audio + Vision)**

Optional Bonus Alignment:
**Creative Storyteller (Interleaved Output)**

## Mandatory Requirements Covered

- ✅ Uses a Gemini model
- ✅ Uses Gemini Live API (real-time audio + vision)
- ✅ Built with Google GenAI SDK or ADK
- ✅ Hosted on Google Cloud
- ✅ Uses at least one Google Cloud service

---

# 3. Core Vision

Closet Copilot is not just a wardrobe database.

It is a **real-time fashion intelligence agent** that:

- Sees clothing
- Understands style
- Reasons about combinations
- Responds naturally to voice interruptions
- Continuously adapts recommendations

The system operates like a stylist that is always present.

---

# 4. Core Features

## 4.1 Closet Digitization

Users can:

- Upload photos of clothing
- Upload short closet videos
- Use Live Vision mode to scan items in real time

AI extracts:
- Category (shirt, pants, shoes, jacket)
- Color
- Pattern
- Material (if detectable)
- Formality level
- Warmth level
- Style tags

All items are stored as structured inventory objects.

---

## 4.2 Daily Outfit Recommendation Engine

The system considers:

- Weather
- Occasion
- User preferences
- Clothing warmth
- Color harmony
- Rotation history (avoid repetition)

Outputs:
- 2–3 outfit options
- Justification for each
- Visual outfit board (generated collage)
- Tags (rain-safe, formal, warm, etc.)

---

## 4.3 Style Check (Photo-Based)

User uploads a selfie wearing an outfit.

AI evaluates:

- Color coordination
- Occasion match
- Weather suitability
- Formality consistency
- Overall balance

Outputs:
- Score breakdown
- Suggested swaps
- Alternative combinations from inventory

---

## 4.4 Live Vision Mode (Gemini Live Integration)

This is the signature feature.

The user keeps the camera on while interacting.

Modes include:

### Scan Mode
- Detect items continuously
- Suggest categories
- Ask clarification questions
- Add items to inventory in real time

### Outfit Build Mode
- User holds up a garment
- AI suggests matching items
- Real-time confidence feedback

### Style Check Mode (Live)
- User stands back wearing outfit
- AI gives streaming feedback
- User can interrupt and redirect

### Shopping Compatibility Mode
- User shows product page or screenshot
- AI evaluates compatibility with wardrobe

Live session properties:
- Interruptible voice interaction
- Streaming responses
- Structured action cards
- Snapshot capture for deeper analysis

---

## 4.5 Wardrobe Gap & ROI Analysis

Closet Copilot computes:

- Coverage across occasions
- Seasonal coverage
- Color palette distribution
- Versatility metrics

Outputs:
- “High ROI Purchases”
- Estimated increase in outfit combinations
- Compatibility percentage
- Visual preview of how item integrates

Example:
“Navy blazer increases outfit combinations by +18 and matches 70% of tops.”

---

# 5. Technical Architecture

## 5.1 Frontend

- Next.js (React-based SPA)
- Tailwind CSS + component library
- WebRTC for live camera streaming
- Microphone integration
- Real-time session state handling

---

## 5.2 Backend

- FastAPI (or Node equivalent)
- Hosted on Google Cloud Run
- Handles:
  - Session management
  - Inventory storage
  - Outfit generation logic
  - Shopping analysis
  - API routing to Gemini

---

## 5.3 AI Layer

- Gemini Live API for:
  - Streaming audio input
  - Streaming vision input
  - Interruptible conversation

- Gemini model for:
  - Image classification
  - Style reasoning
  - Outfit generation
  - Interleaved output generation

---

## 5.4 Data Storage

- Firestore:
  - User inventory
  - Outfit history
  - Preferences
  - Session memory

- Cloud Storage:
  - Clothing images
  - Snapshots
  - Generated outfit boards

---

# 6. Data Model

## Clothing Item Object

- item_id
- user_id
- category
- colors[]
- material
- warmth_level (1–5)
- formality_level (1–5)
- style_tags[]
- image_url
- wear_count
- last_worn_date

---

## Outfit Object

- outfit_id
- items[]
- occasion
- weather_tag
- confidence_score
- created_at
- image_collage_url

---

# 7. User Flows

## Flow 1: First-Time Setup

1. User signs in
2. Uploads closet photos
3. Reviews detected items
4. Saves inventory
5. Receives first recommendation

---

## Flow 2: Daily Recommendation

1. User opens Dashboard
2. System pulls weather
3. User selects occasion
4. AI generates 3 outfits
5. User saves or modifies

---

## Flow 3: Live Session

1. User opens Live Vision
2. Camera activates
3. AI detects clothing
4. User speaks naturally
5. AI responds in streaming mode
6. User interrupts
7. Session adapts instantly

---

# 8. Innovation Highlights

- Real-time multimodal interaction
- Interruptible streaming AI
- Structured wardrobe intelligence
- ROI-based purchase recommendations
- Continuous live reasoning over video feed
- Agentic workflows (scan → store → recommend → evaluate → improve)

---

# 9. Differentiators

Most wardrobe apps:
- Require manual input
- Provide static suggestions
- Are not multimodal
- Do not support real-time interaction

Closet Copilot:
- Sees your closet
- Hears your preferences
- Thinks in real time
- Adapts when interrupted
- Evolves with your wardrobe

---

# 10. Potential Extensions

- Packing assistant for trips
- Laundry-aware recommendations
- Style evolution tracking
- Social sharing of outfit boards
- Sustainable fashion scoring
- Budget optimization engine

---

# 11. Demo Narrative (For Hackathon Submission)

The demo should show:

1. Closet scanning via live camera
2. Real-time item detection
3. Voice interaction with interruption
4. Outfit recommendation generation
5. Wardrobe gap analysis
6. Proof of Google Cloud deployment

---

# 12. Long-Term Vision

Closet Copilot becomes:

- A persistent personal stylist
- A real-time wardrobe intelligence system
- A shopping advisor
- A style optimization engine
- A multimodal AI experience beyond chat

---

# 13. Summary

Closet Copilot is a live, multimodal, interruptible AI wardrobe agent powered by Gemini.

It combines:
- Vision
- Voice
- Structured reasoning
- Interleaved outputs
- Real-time interaction

It demonstrates the full power of Gemini Live in a practical, everyday application that is intuitive, scalable, and visually compelling.