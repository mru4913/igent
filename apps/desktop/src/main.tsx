import React from "react"
import ReactDOM from "react-dom/client"

import App from "./App"
import AvatarPetApp from "./AvatarPetApp"

import "./styles/globals.css"

const params = new URLSearchParams(window.location.search)
const isPetWindow = params.get("window") === "avatar-pet"

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>{isPetWindow ? <AvatarPetApp /> : <App />}</React.StrictMode>
)
