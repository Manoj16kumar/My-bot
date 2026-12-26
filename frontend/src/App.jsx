import { useEffect, useRef, useState } from "react";

const API_URL = "http://127.0.0.1:8000";

function App() {
  // Authentication
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authChecking, setAuthChecking] = useState(true);
  const [authMode, setAuthMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authNotice, setAuthNotice] = useState("");
  const [duplicateRegistered, setDuplicateRegistered] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);

  // Chat
  const [message, setMessage] = useState("");
  const [messages, setMessages] = useState([]);
  const [selectedFile, setSelectedFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(false);

  const fileInputRef = useRef(null);
  const chatEndRef = useRef(null);
  const googleButtonRef = useRef(null);

  const imageExtensions = ["jpg", "jpeg", "png", "webp"];
  const documentExtensions = ["pdf", "docx", "xlsx", "csv", "txt"];

  // Validate an existing session when the app opens.
  useEffect(() => {
    const checkSession = async () => {
      const token = sessionStorage.getItem("access_token");

      if (!token) {
        setAuthChecking(false);
        return;
      }

      try {
        const response = await fetch(`${API_URL}/auth/me`, {
          method: "GET",
          headers: { Authorization: `Bearer ${token}` }
        });

        if (!response.ok) {
          sessionStorage.removeItem("access_token");
          setIsAuthenticated(false);
          setCurrentUser(null);
        } else {
          const data = await response.json();
          setCurrentUser(data.user || data);
          setIsAuthenticated(true);
        }
      } catch (error) {
        console.error("Session validation error:", error);
        setAuthError("Cannot connect to the server. Make sure the backend is running.");
      } finally {
        setAuthChecking(false);
      }
    };

    checkSession();
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  // Render the official Google Identity Services button on the auth screen.
  useEffect(() => {
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
    if (!clientId || isAuthenticated || duplicateRegistered) return;

    let scriptElement;
    let handleScriptLoad;

    const renderGoogleButton = () => {
      if (!window.google?.accounts?.id || !googleButtonRef.current) return;

      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: async (googleResponse) => {
          if (!googleResponse?.credential) {
            setAuthError("Google sign-in did not return a credential. Please try again.");
            return;
          }

          setAuthError("");
          setAuthNotice("");
          setAuthLoading(true);

          try {
            const response = await fetch(`${API_URL}/auth/google`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ credential: googleResponse.credential })
            });

            if (!response.ok) throw new Error(await getErrorMessage(response));
            const data = await response.json();
            if (!data.access_token) throw new Error("Google sign-in did not return an access token.");

            sessionStorage.setItem("access_token", data.access_token);
            setCurrentUser(data.user || null);
            setIsAuthenticated(true);
            setMessages([]);
            setDuplicateRegistered(false);
          } catch (error) {
            setAuthError(error.message || "Google sign-in failed. Please try again.");
          } finally {
            setAuthLoading(false);
          }
        }
      });

    window.google.accounts.id.renderButton(googleButtonRef.current, {
  type: "standard",
  theme: "filled_black",
  size: "large",
  text: "continue_with",
  shape: "pill",
  width: Math.min(350, googleButtonRef.current.offsetWidth || 350)
});
    };

    if (window.google?.accounts?.id) {
      renderGoogleButton();
    } else {
      scriptElement = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
      if (!scriptElement) {
        scriptElement = document.createElement("script");
        scriptElement.src = "https://accounts.google.com/gsi/client";
        scriptElement.async = true;
        scriptElement.defer = true;
        document.head.appendChild(scriptElement);
      }
      handleScriptLoad = renderGoogleButton;
      scriptElement.addEventListener("load", handleScriptLoad);
    }

    return () => {
      if (scriptElement && handleScriptLoad) {
        scriptElement.removeEventListener("load", handleScriptLoad);
      }
    };
}, [isAuthenticated, duplicateRegistered, authMode, authChecking]);
  const getErrorMessage = async (response) => {
    try {
      const data = await response.json();
      if (typeof data.detail === "string") return data.detail;
      if (Array.isArray(data.detail)) {
        return data.detail.map((item) => item.msg).join(", ");
      }
      return data.message || `Request failed (${response.status})`;
    } catch {
      return `Request failed (${response.status})`;
    }
  };

  const handleAuthSubmit = async (event) => {
    event.preventDefault();
    setAuthError("");
    setAuthNotice("");

    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || !password) {
      setAuthError("Please enter your email and password.");
      return;
    }

    if (authMode === "register") {
      if (password.length < 8) {
        setAuthError("Password must contain at least 8 characters.");
        return;
      }
      if (password !== confirmPassword) {
        setAuthError("Passwords do not match.");
        return;
      }
    }

    setAuthLoading(true);

    try {
      if (authMode === "register") {
        const response = await fetch(`${API_URL}/auth/register`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: cleanEmail, password })
        });

        if (!response.ok) {
          throw new Error(await getErrorMessage(response));
        }

        setAuthMode("login");
        setPassword("");
        setConfirmPassword("");
        setAuthNotice("Account created successfully. Please log in.");
      } else {
        const response = await fetch(`${API_URL}/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: cleanEmail, password })
        });

        if (!response.ok) {
          throw new Error(await getErrorMessage(response));
        }

        const data = await response.json();

        if (!data.access_token) {
          throw new Error("Login succeeded but the server did not return an access token.");
        }

        sessionStorage.setItem("access_token", data.access_token);
        setCurrentUser(data.user || { email: cleanEmail });
        setIsAuthenticated(true);
        setPassword("");
        setConfirmPassword("");
        setMessages([]);
      }
    } catch (error) {
      if (authMode === "register" && (error.message || "").toLowerCase().includes("already registered")) {
        setDuplicateRegistered(true);
        setAuthError("");
        setAuthNotice("");
        setPassword("");
        setConfirmPassword("");
      } else {
        setAuthError(error.message || "Unable to complete authentication.");
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const continueWithRegisteredAccount = () => {
    setDuplicateRegistered(false);
    setAuthMode("login");
    setPassword("");
    setAuthError("");
    setAuthNotice("This email is already registered. Enter its password to continue to your chatbot.");
  };

  const loginWithAnotherAccount = () => {
    setDuplicateRegistered(false);
    setAuthMode("login");
    setEmail("");
    setPassword("");
    setConfirmPassword("");
    setAuthError("");
    setAuthNotice("Enter the email address of another account.");
  };

  const switchAuthMode = (mode) => {
    setDuplicateRegistered(false);
    setAuthMode(mode);
    setAuthError("");
    setAuthNotice("");
    setPassword("");
    setConfirmPassword("");
  };

  const handleLogout = () => {
    sessionStorage.removeItem("access_token");
    setIsAuthenticated(false);
    setCurrentUser(null);
    setMessages([]);
    setMessage("");
    setSelectedFile(null);
    setPreview(null);
    setAuthMode("login");
    setAuthError("");
    setAuthNotice("You have been logged out.");
  };

  const getExtension = (filename) =>
    filename.split(".").pop().toLowerCase();

  const isImage = (file) =>
    imageExtensions.includes(getExtension(file.name));

  const isSupported = (file) => {
    const extension = getExtension(file.name);
    return [...imageExtensions, ...documentExtensions].includes(extension);
  };

  const handleFileSelect = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!isSupported(file)) {
      alert("Supported files: PDF, DOCX, XLSX, CSV, TXT, JPG, PNG and WEBP.");
      event.target.value = "";
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      alert("Maximum file size is 10 MB.");
      event.target.value = "";
      return;
    }

    setSelectedFile(file);

    if (isImage(file)) {
      const reader = new FileReader();
      reader.onload = () => setPreview(reader.result);
      reader.readAsDataURL(file);
    } else {
      setPreview(null);
    }
  };

  const removeFile = () => {
    setSelectedFile(null);
    setPreview(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const sendMessage = async () => {
    const userMessage = message.trim();
    if ((!userMessage && !selectedFile) || loading) return;

    const token = sessionStorage.getItem("access_token");
    if (!token) {
      handleLogout();
      setAuthError("Please log in to continue.");
      return;
    }

    const fileToSend = selectedFile;
    const imagePreview = preview;
    const displayMessage = userMessage || (fileToSend ? "Summarize this file." : "");

    setMessages((previous) => [
      ...previous,
      {
        id: Date.now(),
        sender: "user",
        text: displayMessage,
        fileName: fileToSend?.name,
        image: imagePreview
      }
    ]);

    setMessage("");
    setSelectedFile(null);
    setPreview(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    setLoading(true);

    try {
      let response;

      if (fileToSend) {
        const formData = new FormData();
        formData.append("file", fileToSend);
        formData.append("message", displayMessage);

        const endpoint = isImage(fileToSend) ? "/image" : "/file";
        response = await fetch(`${API_URL}${endpoint}`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: formData
        });
      } else {
        response = await fetch(`${API_URL}/chat`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ message: userMessage })
        });
      }

      if (response.status === 401) {
        sessionStorage.removeItem("access_token");
        setIsAuthenticated(false);
        setCurrentUser(null);
        throw new Error("Your session has expired. Please log in again.");
      }

      if (!response.ok) {
        throw new Error(await getErrorMessage(response));
      }

      const data = await response.json();
      setMessages((previous) => [
        ...previous,
        {
          id: Date.now() + 1,
          sender: "bot",
          text: data.bot_response || "No response received.",
          sources: data.sources || []
        }
      ]);
    } catch (error) {
      console.error("Chat error:", error);
      setMessages((previous) => [
        ...previous,
        {
          id: Date.now() + 1,
          sender: "bot",
          text: error.message || "Unable to connect to the AI server.",
          sources: []
        }
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendMessage();
    }
  };

  const styles = {
    app: {
      minHeight: "100vh",
      background: "#f4f6fb",
      display: "flex",
      justifyContent: "center",
      alignItems: "center",
      padding: "20px",
      fontFamily: "Arial, sans-serif"
    },
    container: {
      width: "100%",
      maxWidth: "850px",
      height: "90vh",
      minHeight: "500px",
      background: "#fff",
      borderRadius: "18px",
      display: "flex",
      flexDirection: "column",
      overflow: "hidden",
      boxShadow: "0 8px 35px rgba(0,0,0,0.08)"
    },
    header: {
      padding: "20px 25px",
      borderBottom: "1px solid #eee",
      display: "flex",
      alignItems: "center",
      gap: "12px"
    },
    logo: {
      width: "42px",
      height: "42px",
      borderRadius: "50%",
      background: "#5b5ce2",
      color: "#fff",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      fontSize: "21px",
      flexShrink: 0
    },
    title: { margin: 0, fontSize: "19px", color: "#222" },
    subtitle: { margin: "4px 0 0", fontSize: "12px", color: "#888" },
    chatArea: {
      flex: 1,
      padding: "25px",
      overflowY: "auto",
      display: "flex",
      flexDirection: "column",
      gap: "18px"
    },
    welcome: { textAlign: "center", margin: "auto", color: "#777" },
    messageRow: {
      display: "flex",
      flexDirection: "column",
      maxWidth: "85%",
      gap: "7px"
    },
    userRow: { alignSelf: "flex-end", alignItems: "flex-end" },
    botRow: { alignSelf: "flex-start", alignItems: "flex-start" },
    userBubble: {
      background: "#5b5ce2",
      color: "#fff",
      padding: "13px 17px",
      borderRadius: "16px 16px 3px 16px",
      whiteSpace: "pre-wrap",
      lineHeight: "1.5",
      overflowWrap: "anywhere"
    },
    botBubble: {
      background: "#f0f1f5",
      color: "#222",
      padding: "13px 17px",
      borderRadius: "16px 16px 16px 3px",
      whiteSpace: "pre-wrap",
      lineHeight: "1.6",
      overflowWrap: "anywhere"
    },
    image: {
      maxWidth: "220px",
      maxHeight: "220px",
      objectFit: "cover",
      borderRadius: "12px",
      marginBottom: "8px"
    },
    sources: { fontSize: "12px", color: "#666", marginTop: "8px" },
    sourceLink: {
      display: "block",
      color: "#5555c8",
      marginTop: "5px",
      overflowWrap: "anywhere"
    },
    loading: { color: "#888", fontSize: "14px", padding: "10px" },
    inputArea: {
      padding: "15px 20px",
      borderTop: "1px solid #eee",
      background: "#fff"
    },
    previewArea: {
      display: "flex",
      alignItems: "center",
      gap: "10px",
      marginBottom: "12px",
      background: "#f6f6fa",
      padding: "10px",
      borderRadius: "10px"
    },
    previewImage: {
      width: "60px",
      height: "60px",
      objectFit: "cover",
      borderRadius: "8px"
    },
    fileIcon: {
      width: "45px",
      height: "45px",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      background: "#e6e7ff",
      borderRadius: "8px",
      fontSize: "22px"
    },
    removeButton: {
      marginLeft: "auto",
      border: "none",
      background: "#ffe5e5",
      color: "#d33",
      borderRadius: "50%",
      width: "27px",
      height: "27px",
      cursor: "pointer"
    },
    inputRow: { display: "flex", alignItems: "center", gap: "10px" },
    input: {
      flex: 1,
      minWidth: 0,
      border: "1px solid #ddd",
      borderRadius: "12px",
      padding: "14px",
      fontSize: "14px",
      outline: "none"
    },
    iconButton: {
      border: "none",
      background: "#f0f1f5",
      borderRadius: "10px",
      width: "45px",
      height: "45px",
      fontSize: "20px",
      cursor: "pointer"
    },
    sendButton: {
      border: "none",
      background: "#5b5ce2",
      color: "#fff",
      borderRadius: "10px",
      padding: "0 20px",
      height: "45px",
      fontSize: "14px",
      cursor: "pointer"
    }
  };

  if (authChecking) {
    return (
      <div style={styles.app}>
        <div style={{ color: "#666" }}>Checking your login session...</div>
      </div>
    );
  }

  // Dark, animated authentication experience. Authentication logic remains unchanged.
 
const authVisualStyles = `
  /* Import fonts from Google Fonts */
  @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Space+Grotesk:wght@400;500;600;700&display=swap');

  /* MAIN LOGIN PAGE BACKGROUND */
  .auth-scene {
    min-height: 100vh;
    position: relative;
    isolation: isolate;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 36px 22px;
    box-sizing: border-box;
    background: #050610;
    color: #f7f7ff;
    font-family: 'DM Sans', sans-serif;
  }

  /* BACKGROUND EFFECTS */
  .auth-scene:before,
  .auth-scene:after {
    content: '';
    position: absolute;
    z-index: -2;
    inset: -25%;
    pointer-events: none;
  }

  /* ANIMATED GRADIENT BACKGROUND */
  .auth-scene:before {
    background:
      radial-gradient(ellipse at 18% 25%, rgba(75,55,190,.38), transparent 38%),
      radial-gradient(ellipse at 82% 68%, rgba(0,190,210,.20), transparent 34%),
      radial-gradient(ellipse at 55% 5%, rgba(135,55,190,.22), transparent 30%);
    filter: blur(22px);
    animation: nebulaDrift 14s ease-in-out infinite alternate;
  }

  /* BACKGROUND GRID */
  .auth-scene:after {
    inset: 0;
    z-index: -1;
    opacity: .22;
    background-image:
      linear-gradient(rgba(255,255,255,.035) 1px, transparent 1px),
      linear-gradient(90deg, rgba(255,255,255,.035) 1px, transparent 1px);
    background-size: 54px 54px;
    mask-image: linear-gradient(to bottom, black, transparent 92%);
  }

  /* FLOATING ELLIPSES */
  .auth-orb {
    position: absolute;
    z-index: -1;
    border-radius: 50%;
    filter: blur(1px);
    pointer-events: none;
    animation: orbFloat 6s ease-in-out infinite;
  }

  /* FIRST ELLIPSE */
  .auth-orb.one {
    width: 330px;
    height: 330px;
    left: -130px;
    top: 12%;
    border: 1px solid rgba(147,125,255,.22);
    box-shadow:
      inset 0 0 80px rgba(105,80,255,.10),
      0 0 90px rgba(105,80,255,.10);
  }

  /* SECOND ELLIPSE */
  .auth-orb.two {
    width: 220px;
    height: 220px;
    right: -75px;
    bottom: 8%;
    border: 1px solid rgba(66,222,229,.22);
    animation-delay: -5s;
  }

  /* LOGIN PAGE LAYOUT */
  .auth-layout {
    width: min(1050px, 100%);
    display: grid;
    grid-template-columns: 1.05fr .95fr;
    align-items: center;
    gap: clamp(34px, 7vw, 90px);
    position: relative;
  }

  /* LEFT SIDE INTRODUCTION */
  .auth-intro {
    padding: 20px 0;
    max-width: 490px;
  }

  /* BRAND NAME */
  .auth-brand {
    display: inline-flex;
    align-items: center;
    gap: 11px;
    color: #e9e8ff;
    font: 600 13px 'Space Grotesk', sans-serif;
    letter-spacing: .16em;
    text-transform: uppercase;
    margin-bottom: 56px;
  }

  /* BRAND ICON */
  .auth-brand-mark {
    width: 38px;
    height: 38px;
    display: grid;
    place-items: center;
    border: 1px solid rgba(171,157,255,.42);
    border-radius: 13px;
    color: #d8d0ff;
    background: linear-gradient(145deg, rgba(123,98,255,.28), rgba(30,206,220,.10));
    box-shadow: 0 0 28px rgba(120,99,255,.22);
    font-size: 21px;
  }

  /* SMALL HEADING */
  .auth-eyebrow {
    color: #9c91ff;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: .22em;
    text-transform: uppercase;
    margin: 0 0 18px;
  }

  /* MAIN HEADING */
  .auth-headline {
    font: 600 clamp(38px, 5.2vw, 64px)/1.04 'Space Grotesk', sans-serif;
    letter-spacing: -.055em;
    margin: 0 0 22px;
    color: #fff;
  }

  /* GRADIENT HEADING TEXT */
  .auth-headline span {
    background: linear-gradient(95deg, #b6a9ff 8%, #75e8e5 90%);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
  }

  /* DESCRIPTION */
  .auth-description {
    color: #a6a8c0;
    font-size: 15px;
    line-height: 1.8;
    max-width: 420px;
    margin: 0;
  }

  /* FEATURE LIST */
  .auth-feature-row {
    display: flex;
    gap: 18px;
    flex-wrap: wrap;
    margin-top: 34px;
    color: #c3c4d7;
    font-size: 12px;
  }

  .auth-feature {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .auth-feature i {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #7de5e1;
    box-shadow: 0 0 12px #7de5e1;
  }

  /* LOGIN CARD */
  .auth-card {
    width: 100%;
    max-width: 430px;
    justify-self: end;
    padding: clamp(25px, 4vw, 38px);
    box-sizing: border-box;
    border: 1px solid rgba(184,180,255,.18);
    border-radius: 25px;
    background: linear-gradient(145deg, rgba(23,24,48,.88), rgba(12,14,29,.88));
    box-shadow:
      0 28px 100px rgba(0,0,0,.48),
      inset 0 1px 0 rgba(255,255,255,.08);
    backdrop-filter: blur(22px);
  }

  /* LOGIN CARD TOP SECTION */
  .auth-card-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 25px;
  }

  .auth-card-kicker {
    color: #9295b3;
    font-size: 11px;
    letter-spacing: .16em;
    text-transform: uppercase;
    font-weight: 700;
  }

  .auth-live {
    display: flex;
    align-items: center;
    gap: 7px;
    color: #8de4d7;
    font-size: 11px;
  }

  .auth-live:before {
    content: '';
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #69e6c8;
    box-shadow: 0 0 12px #69e6c8;
  }

  /* LOGIN TITLE */
  .auth-title {
    font: 600 28px 'Space Grotesk', sans-serif;
    letter-spacing: -.04em;
    color: #fff;
    margin: 0 0 8px;
  }

  .auth-subtitle {
    color: #9b9db6;
    font-size: 13px;
    line-height: 1.6;
    margin: 0 0 24px;
  }

  /* LOGIN AND SIGNUP TABS */
  .auth-tabs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    padding: 4px;
    background: rgba(5,7,20,.65);
    border: 1px solid rgba(255,255,255,.07);
    border-radius: 12px;
    margin-bottom: 22px;
    gap: 4px;
  }

  .auth-tab {
    border: 0;
    border-radius: 9px;
    padding: 11px;
    color: #9295ae;
    background: transparent;
    font: 600 13px 'DM Sans', sans-serif;
    cursor: pointer;
    transition: .2s;
  }

  .auth-tab.active {
    color: #fff;
    background: linear-gradient(110deg, rgba(116,91,255,.35), rgba(54,191,204,.18));
    box-shadow: inset 0 0 0 1px rgba(173,160,255,.2);
  }

  /* INPUT LABELS */
  .auth-field-label {
    display: block;
    color: #c9cadd;
    font-size: 12px;
    font-weight: 600;
    margin: 0 0 8px;
  }

  /* INPUT FIELDS */
  .auth-field {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid rgba(177,179,216,.17);
    border-radius: 11px;
    padding: 13px 14px;
    margin: 0 0 17px;
    background: rgba(5,7,20,.52);
    color: #fff;
    font: 14px 'DM Sans', sans-serif;
    outline: none;
    transition: border-color .2s, box-shadow .2s;
  }

  .auth-field::placeholder {
    color: #666b89;
  }

  .auth-field:focus {
    border-color: rgba(145,128,255,.8);
    box-shadow: 0 0 0 3px rgba(126,105,255,.13);
  }

  /* PRIMARY LOGIN BUTTON */
  .auth-primary {
    width: 100%;
    border: 0;
    border-radius: 11px;
    padding: 14px;
    margin-top: 5px;
    background: linear-gradient(100deg, #7865f6, #4cbecb);
    color: white;
    font: 700 14px 'DM Sans', sans-serif;
    cursor: pointer;
    box-shadow: 0 9px 28px rgba(87,102,224,.23);
    transition: transform .2s, filter .2s;
  }

  .auth-primary:hover {
    transform: translateY(-1px);
    filter: brightness(1.08);
  }

  .auth-primary:disabled {
    opacity: .6;
    cursor: not-allowed;
    transform: none;
  }

  /* GOOGLE SIGN-IN DIVIDER */
  .auth-divider {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 21px 0 17px;
    color: #777b98;
    font-size: 10px;
    letter-spacing: .18em;
  }

  .auth-divider:before,
  .auth-divider:after {
    content: '';
    height: 1px;
    flex: 1;
    background: rgba(255,255,255,.10);
  }

  .auth-google {
    display: flex;
    justify-content: center;
    min-height: 42px;
  }

  /* FOOTNOTE AND ALERTS */
  .auth-footnote {
    text-align: center;
    color: #777b96;
    font-size: 11px;
    line-height: 1.6;
    margin: 22px 0 0;
  }

  .auth-alert {
    padding: 11px 12px;
    border-radius: 10px;
    font-size: 12px;
    line-height: 1.5;
    margin: 0 0 15px;
  }

  .auth-alert.error {
    background: rgba(190,55,75,.13);
    border: 1px solid rgba(255,115,133,.24);
    color: #ffb5bf;
  }

  .auth-alert.notice {
    background: rgba(42,173,133,.12);
    border: 1px solid rgba(92,220,177,.2);
    color: #9be9cf;
  }

  /* ACCOUNT SUCCESS ICON */
  .auth-success-icon {
    width: 58px;
    height: 58px;
    border-radius: 18px;
    display: grid;
    place-items: center;
    margin: 0 auto 20px;
    background: linear-gradient(140deg, rgba(117,99,255,.32), rgba(66,204,211,.18));
    border: 1px solid rgba(176,165,255,.3);
    color: #b8b0ff;
    font-size: 27px;
  }

  /* BACKGROUND ANIMATION */
 
/* BACKGROUND ANIMATION */
@keyframes nebulaDrift {
  0% {
    transform: translate3d(-2%, 1%, 0) scale(1);
  }

  100% {
    transform: translate3d(3%, -2%, 0) scale(1.08);
  }
}

/* ROBOT POSITION */
.auth-brand {
  position: relative;
  overflow: visible;
}

/* ROBOT MOVEMENT */
.cute-bot {
  position: absolute;
  width: 42px;
  height: 60px;
  right: -8px;
  top: -55px;
  z-index: 10;
  animation: robotJourney 4s cubic-bezier(.2,.75,.2,1) forwards;
}

/* ANTENNA */
.bot-antenna {
  position: absolute;
  width: 3px;
  height: 9px;
  top: 0;
  left: 20px;
  background: #8de8ef;
}

.bot-antenna::after {
  content: "";
  position: absolute;
  width: 7px;
  height: 7px;
  top: -5px;
  left: -2px;
  border-radius: 50%;
  background: #9d8aff;
  box-shadow: 0 0 10px #9d8aff;
}

/* ROBOT HEAD */
.bot-head {
  position: absolute;
  top: 9px;
  left: 4px;
  width: 34px;
  height: 25px;
  border-radius: 9px;
  background: linear-gradient(135deg, #b8a9ff, #66dce7);
  border: 2px solid #e5e1ff;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  box-shadow: 0 0 15px rgba(105, 220, 235, .5);
}

.bot-eye {
  width: 5px;
  height: 7px;
  border-radius: 50%;
  background: #101329;
}

/* ROBOT BODY */
.bot-body {
  position: absolute;
  top: 36px;
  left: 10px;
  width: 24px;
  height: 17px;
  border-radius: 6px;
  background: linear-gradient(135deg, #8e7bff, #50cbd8);
}

/* ARMS */
.bot-arm {
  position: absolute;
  top: 38px;
  width: 6px;
  height: 15px;
  border-radius: 5px;
  background: #a99aff;
}

.bot-arm.left {
  left: 3px;
  transform: rotate(20deg);
}

.bot-arm.right {
  right: 3px;
  transform: rotate(-20deg);
}

/* LEGS */
.bot-leg {
  position: absolute;
  top: 51px;
  width: 7px;
  height: 10px;
  border-radius: 4px;
  background: #b8a9ff;
}

.bot-leg.left {
  left: 13px;
  animation: robotLeg 0.3s infinite alternate;
}

.bot-leg.right {
  right: 13px;
  animation: robotLeg 0.3s infinite alternate-reverse;
}

/* ROBOT JOURNEY */
@keyframes robotJourney {
  0% {
    transform: translate(75vw, -70vh) rotate(15deg);
  }

  65% {
    transform: translate(20vw, -15vh) rotate(-8deg);
  }

  85% {
    transform: translate(0, 5px) rotate(5deg);
  }

  100% {
    transform: translate(0, 0) rotate(0deg);
  }
}

@keyframes robotLeg {
  from {
    transform: rotate(-25deg);
  }

  to {
    transform: rotate(25deg);
  }
}


  /* ELLIPSE MOVEMENT ANIMATION */
  @keyframes orbFloat {
    0%, 100% {
      transform: translateY(0) rotate(0deg);
    }

    50% {
      transform: translateY(-22px) rotate(8deg);
    }
  }

  /* MOBILE RESPONSIVE DESIGN */
  @media (max-width: 760px) {
    .auth-scene {
      padding: 24px 16px;
    }

    .auth-layout {
      grid-template-columns: 1fr;
      max-width: 440px;
      gap: 22px;
    }

    .auth-intro {
      padding: 0;
      text-align: center;
    }

    .auth-brand {
      margin-bottom: 22px;
    }

    .auth-headline {
      font-size: 38px;
    }

    .auth-description {
      margin: auto;
      font-size: 13px;
    }

    .auth-feature-row {
      justify-content: center;
      margin-top: 18px;
    }

    .auth-card {
      justify-self: center;
    }

    .auth-intro .auth-eyebrow {
      margin-bottom: 12px;
    }
  }

  /* REDUCE ANIMATION FOR ACCESSIBILITY SETTINGS */
  @media (prefers-reduced-motion: reduce) {
    .auth-scene:before,
    .auth-orb {
      animation: none;
    }
  }
`;


  if (authChecking) {
    return (
      <div style={styles.app}>
        <div style={{ color: "#666" }}>Checking your login session...</div>
      </div>
    );
  }

  // Existing-account message shown when registration returns HTTP 409.
  if (!isAuthenticated && duplicateRegistered) {
    return (
      <div className="auth-scene">
        <style>{authVisualStyles}</style>
        <div className="auth-orb one" /><div className="auth-orb two" />
        <div className="auth-layout" style={{gridTemplateColumns:"1fr",maxWidth:470}}>
          <section className="auth-card" style={{justifySelf:"center",textAlign:"center"}}>
            <div className="auth-success-icon">✓</div>
            <p className="auth-eyebrow">ACCOUNT FOUND</p>
            <h1 className="auth-title">You're already registered!</h1>
            <p className="auth-subtitle">An account with this email address already exists.</p>
            <p style={{color:"#a99fff",fontSize:13,fontWeight:700,overflowWrap:"anywhere",margin:"0 0 24px"}}>{email.trim().toLowerCase()}</p>
            <button type="button" onClick={continueWithRegisteredAccount} className="auth-primary" style={{marginBottom:12}}>Continue to Chatbot</button>
            <button type="button" onClick={loginWithAnotherAccount} className="auth-tab" style={{width:"100%",border:"1px solid rgba(255,255,255,.13)",padding:13}}>Login with another account</button>
          </section>
        </div>
      </div>
    );
  }

  // Login / Sign-up screen
  if (!isAuthenticated) {
    return (
      <div className="auth-scene">
        <style>{authVisualStyles}</style>
        <div className="auth-orb one" /><div className="auth-orb two" />
        <div className="auth-layout">
          <section className="auth-intro">
            <div className="auth-brand">
  <span className="auth-brand-mark">✦</span>
  MY AI ASSISTANT

  <span className="cute-bot" aria-label="Cute robot">
    <span className="bot-antenna" />
    <span className="bot-head">
      <span className="bot-eye" />
      <span className="bot-eye" />
    </span>
    <span className="bot-body" />
    <span className="bot-arm left" />
    <span className="bot-arm right" />
    <span className="bot-leg left" />
    <span className="bot-leg right" />
  </span>
</div>
            <p className="auth-eyebrow">YOUR INTELLIGENCE, REIMAGINED</p>
            <h1 className="auth-headline">Think bigger.<br/><span>Create without limits.</span></h1>
            <p className="auth-description">A smarter space to explore ideas, understand files, and turn your questions into momentum.</p>
            <div className="auth-feature-row"><span className="auth-feature"><i/> Intelligent chat</span><span className="auth-feature"><i/> File & image insights</span><span className="auth-feature"><i/> Private workspace</span></div>
          </section>

          <section className="auth-card">
            <div className="auth-card-top"><span className="auth-card-kicker">WELCOME TO YOUR SPACE</span><span className="auth-live">SYSTEM ONLINE</span></div>
            <h2 className="auth-title">{authMode === "login" ? "Welcome back" : "Create your account"}</h2>
            <p className="auth-subtitle">{authMode === "login" ? "Sign in to continue your AI journey." : "Create an account to get started."}</p>

            <div className="auth-tabs">
              { ["login", "register"].map((mode) => (
                <button key={mode} type="button" onClick={() => switchAuthMode(mode)} className={`auth-tab ${authMode === mode ? "active" : ""}`}>
                  {mode === "login" ? "Login" : "Sign Up"}
                </button>
              )) }
            </div>

            {authError && <div role="alert" className="auth-alert error">{authError}</div>}
            {authNotice && <div role="status" className="auth-alert notice">{authNotice}</div>}

            <form onSubmit={handleAuthSubmit}>
              <label htmlFor="auth-email" className="auth-field-label">Email address</label>
              <input id="auth-email" type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(event) => setEmail(event.target.value)} required className="auth-field" />

              <label htmlFor="auth-password" className="auth-field-label">Password</label>
              <input id="auth-password" type="password" autoComplete={authMode === "login" ? "current-password" : "new-password"} placeholder="Enter your password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={authMode === "register" ? 8 : undefined} className="auth-field" />

              {authMode === "register" && <>
                <label htmlFor="auth-confirm-password" className="auth-field-label">Confirm password</label>
                <input id="auth-confirm-password" type="password" autoComplete="new-password" placeholder="Re-enter your password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required className="auth-field" />
              </>}

              <button type="submit" disabled={authLoading} className="auth-primary">
                {authLoading ? "Please wait..." : authMode === "login" ? "Login to your account  →" : "Create account  →"}
              </button>
            </form>

            <div className="auth-divider">OR CONTINUE WITH</div>
            <div ref={googleButtonRef} className="auth-google" />
            {!import.meta.env.VITE_GOOGLE_CLIENT_ID && <p style={{color:"#f0bc7b",fontSize:11,textAlign:"center",margin:"9px 0 0"}}>Google sign-in needs a Google OAuth Client ID in frontend/.env.</p>}
            <p className="auth-footnote">Secure sign-in · Your personal AI workspace</p>
          </section>
        </div>
      </div>
    );
  }

  // Authenticated chatbot
  return (
    <div style={styles.app}>
      <div style={styles.container}>
        <div style={styles.header}>
          <div style={styles.logo}>✦</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 style={styles.title}>My AI Assistant</h2>
            <p style={styles.subtitle}>Text · Images · PDF · Word · Excel · Resume</p>
          </div>
          <button
            onClick={handleLogout}
            style={{
              border: "1px solid #e5e5ef",
              background: "#fff",
              color: "#5555c8",
              borderRadius: "9px",
              padding: "9px 13px",
              cursor: "pointer",
              fontWeight: "bold"
            }}
          >
            Logout
          </button>
        </div>

        <div style={styles.chatArea}>
          {messages.length === 0 && (
            <div style={styles.welcome}>
              <h2>Hello! 👋</h2>
              <p>How can I help you today?</p>
              <p>Upload a document, resume, spreadsheet or image.</p>
            </div>
          )}

          {messages.map((chat) => (
            <div
              key={chat.id}
              style={{
                ...styles.messageRow,
                ...(chat.sender === "user" ? styles.userRow : styles.botRow)
              }}
            >
              <strong style={{ fontSize: "12px", color: "#888" }}>
                {chat.sender === "user" ? "You" : "AI Assistant"}
              </strong>

              <div style={chat.sender === "user" ? styles.userBubble : styles.botBubble}>
                {chat.image && <img src={chat.image} alt="Uploaded" style={styles.image} />}
                {chat.fileName && (
                  <div style={{ marginBottom: "8px", fontSize: "13px" }}>
                    📎 {chat.fileName}
                  </div>
                )}
                <div>{chat.text}</div>

                {chat.sources?.length > 0 && (
                  <div style={styles.sources}>
                    <strong>Sources:</strong>
                    {chat.sources.map((source, index) => (
                      <a
                        key={index}
                        href={source.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={styles.sourceLink}
                      >
                        {source.title || source.url}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}

          {loading && (
            <div style={styles.loading}>
              AI is reading your file or preparing a response...
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        <div style={styles.inputArea}>
          {selectedFile && (
            <div style={styles.previewArea}>
              {preview ? (
                <img src={preview} alt="Preview" style={styles.previewImage} />
              ) : (
                <div style={styles.fileIcon}>📄</div>
              )}
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: "13px", fontWeight: "bold" }}>{selectedFile.name}</div>
                <div style={{ fontSize: "11px", color: "#888" }}>
                  {(selectedFile.size / 1024).toFixed(1)} KB
                </div>
              </div>
              <button onClick={removeFile} style={styles.removeButton} title="Remove file">×</button>
            </div>
          )}

          <div style={styles.inputRow}>
            <button
              style={styles.iconButton}
              onClick={() => fileInputRef.current?.click()}
              disabled={loading}
              title="Upload a file"
            >📎</button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.xlsx,.csv,.txt,.jpg,.jpeg,.png,.webp"
              onChange={handleFileSelect}
              style={{ display: "none" }}
            />

            <input
              type="text"
              placeholder={selectedFile ? "Ask a question about your file..." : "Type your message..."}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              onKeyDown={handleKeyDown}
              style={styles.input}
              disabled={loading}
            />

            <button
              onClick={sendMessage}
              disabled={loading || (!message.trim() && !selectedFile)}
              style={{
                ...styles.sendButton,
                opacity: loading || (!message.trim() && !selectedFile) ? 0.5 : 1
              }}
            >
              {loading ? "..." : "Send ➤"}
            </button>
          </div>

          <div style={{
            fontSize: "11px",
            color: "#999",
            marginTop: "9px",
            textAlign: "center"
          }}>
            PDF, DOCX, XLSX, CSV, TXT, JPG, PNG and WEBP · Max 10 MB
          </div>
        </div>
      </div>
    </div>
  );
}

const authLabelStyle = {
  display: "block",
  color: "#37384d",
  fontSize: "13px",
  fontWeight: "bold",
  marginBottom: "8px"
};

const authInputStyle = {
  width: "100%",
  boxSizing: "border-box",
  border: "1px solid #e1e2ed",
  borderRadius: "10px",
  padding: "13px 14px",
  fontSize: "14px",
  outline: "none",
  marginBottom: "18px",
  background: "#fff"
};

export default App;
