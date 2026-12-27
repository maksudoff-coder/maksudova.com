/* Tutor Maksudova — the video lesson room (one teacher, one student).
   Loaded by index.html only when a lesson is opened.

   How it works
   - Picture and sound: WebRTC, straight between the two browsers. /api/room only introduces them.
   - Everything else (board, chat, cursor, activities) goes over data channels of the same connection.
   - An activity (skill, game, quiz) really runs in one place: a hidden-chrome frame on the student's
     device, so the SmartScore and scores are saved as usual. The teacher sees a live copy of that
     frame (Mirror) and can click and type in it (Remote).

   Parts: Net (connection) · Mirror/Remote (shared activity) · Board · Ink · Chat · Rec · UI */
var TMRoom = (function(){
  "use strict";

  /* ------------------------------------------------------------------ helpers */
  const A = () => window.TMApp, esc = s => A().esc(s);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const uid = () => { const a = new Uint8Array(15); crypto.getRandomValues(a); return Array.from(a, x => "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"[x % 62]).join(""); };
  const clock = s => { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), c = s % 60; return (h ? h + ":" : "") + String(m).padStart(2, "0") + ":" + String(c).padStart(2, "0"); };
  const store = { get(k){ try{ return localStorage.getItem("tm-room-" + k); }catch(e){ return null; } }, set(k, v){ try{ localStorage.setItem("tm-room-" + k, v); }catch(e){} } };
  const canShare = () => !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
  const PHONE = () => Math.min(screen.width, screen.height) < 600;

  const I = {
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3"/>',
    micOff: '<path d="M9 9V6a3 3 0 0 1 6 0v5M15 13.500A3 3 0 0 1 9 12M5.500 11.500a6.500 6.500 0 0 0 10.600 5M18.500 11.500c0 .8-.1 1.500-.4 2.200M12 18v3M4 4l16 16"/>',
    cam: '<rect x="3" y="6.500" width="12" height="11" rx="2.500"/><path d="M15 10.500l6-3.500v10l-6-3.500z"/>',
    camOff: '<path d="M7 6.500h5.500A2.500 2.500 0 0 1 15 9v1.500l6-3.500v10l-4-2.300M15 15v0a2.500 2.500 0 0 1-2.500 2.500h-7A2.500 2.500 0 0 1 3 15V9a2.500 2.500 0 0 1 1.700-2.400M4 4l16 16"/>',
    screen: '<rect x="3" y="4.500" width="18" height="12" rx="2"/><path d="M8.500 20h7M12 13.500V8M9.500 10.200L12 7.700l2.500 2.500"/>',
    board: '<rect x="3" y="4.500" width="18" height="13" rx="2"/><path d="M7 13.500c2-4 3-4 4-1.500s2 1.500 5-3M9 20.500l1.500-3M15 20.500l-1.500-3"/>',
    game: '<rect x="3" y="7" width="18" height="11" rx="5.500"/><path d="M8.500 10.500v4M6.500 12.500h4"/><circle cx="15" cy="13.800" r=".8" fill="currentColor"/><circle cx="17.500" cy="11.300" r=".8" fill="currentColor"/>',
    chat: '<path d="M4 6.500A2.500 2.500 0 0 1 6.500 4h11A2.500 2.500 0 0 1 20 6.500v7a2.500 2.500 0 0 1-2.500 2.500H11l-4.500 4v-4A2.500 2.500 0 0 1 4 13.500z"/>',
    smile: '<circle cx="12" cy="12" r="8.500"/><path d="M8.500 14a4.200 4.200 0 0 0 7 0"/><path d="M9.200 9.800v.1M14.800 9.800v.1"/>',
    hand: '<path d="M8 12V6.200a1.400 1.400 0 0 1 2.800 0V11 4.700a1.400 1.400 0 0 1 2.800 0V11 6a1.400 1.400 0 0 1 2.800 0v7.500c0 4-2.200 6.500-5.500 6.500-2.700 0-4-1.200-5.200-3.600L4 13.200c-.7-1.500 1.200-2.500 2.200-1.200z"/>',
    more: '<circle cx="5.500" cy="12" r="1.300" fill="currentColor"/><circle cx="12" cy="12" r="1.300" fill="currentColor"/><circle cx="18.500" cy="12" r="1.300" fill="currentColor"/>',
    leave: '<path d="M3.500 14.500c4.700-5 12.300-5 17 0l-2 2.500-3.500-1.700v-2.600a10 10 0 0 0-6 0v2.600L5.500 17z"/>',
    face: '<circle cx="12" cy="9" r="4"/><path d="M4.500 20a7.500 7.500 0 0 1 15 0"/>',
    clip: '<path d="M19 11.500l-7.300 7.300a4.500 4.500 0 0 1-6.400-6.400l8-8a3 3 0 0 1 4.300 4.300l-7.700 7.700a1.500 1.500 0 0 1-2.200-2.200l6.800-6.700"/>',
    send: '<path d="M4 12l16-7.500-5 15.500-3.500-6z"/>',
    pen: '<path d="M4 20l1-4L16 5l3 3L8 19z"/>', hl: '<path d="M6 15l8-10 4 3-8 10-4 1zM4 21h9"/>', line: '<path d="M5 19L19 5"/>', rect: '<rect x="4.500" y="6" width="15" height="12"/>',
    circle: '<ellipse cx="12" cy="12" rx="8" ry="6.500"/>', text: '<path d="M5 6.500V5h14v1.500M12 5v14M9.500 19h5"/>', eraser: '<path d="M4.500 15.500l9-9.500 6 5.500-7.500 8H8z M9 11l6 5.500"/>',
    point: '<circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/>', image: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M4 16l4.500-4.500 4 4 3-3L20 17"/><circle cx="15.500" cy="9.500" r="1.300"/>',
    undo: '<path d="M8 6L4 10l4 4M4.500 10H14a5 5 0 0 1 0 10h-3"/>', trash: '<path d="M5 7h14M9.500 7V4.500h5V7M7 7l1 13h8l1-13"/>', save: '<path d="M12 4v11M7.500 11l4.500 4.500 4.500-4.500M5 20h14"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>', swap: '<path d="M4 8h14l-3.500-3.500M20 16H6l3.500 3.500"/>', pause: '<path d="M8.500 5v14M15.500 5v14"/>', play: '<path d="M7 5l12 7-12 7z"/>', full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    rec: '<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="4" fill="currentColor"/>', gear: '<circle cx="12" cy="12" r="3.200"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.100 2.100M16.300 16.300l2.100 2.100M5.600 18.400l2.100-2.100M16.300 7.700l2.100-2.100"/>'
  };
  const icon = k => '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.900" stroke-linecap="round" stroke-linejoin="round">' + I[k] + '</svg>';

  let R = null;   // the open room

  /* ------------------------------------------------------------------ sounds */
  function ding(notes){
    try{
      const ac = R.ac || (R.ac = new (window.AudioContext || window.webkitAudioContext)());
      notes.forEach((f, i) => { const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * 0.13; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + 0.4); });
    }catch(e){}
  }

  /* ================================================================== NET
     The teacher always makes the offer. Four fixed lines are opened at the start (microphone, camera,
     screen, screen sound); turning things on and off only swaps the track, so nothing is renegotiated. */
  const FAST = 900, SLOW = 4500, CHUNK = 15000;
  const Net = {
    call(action, body){ return CF.call("room/" + action, Object.assign({ room: R.sid, cid: R.cid }, body)); },
    async join(){
      const r = await Net.call("join");
      R.after = r.after; R.ice = r.iceServers; R.relay = r.relay; R.joined = true;
      await Net.send({ t: "hello" });
      Net.poll();
      R.statT = setInterval(Net.stats, 2000);
    },
    send(m, to){ return Net.call("send", { msg: m, to: to || "" }).catch(() => {}); },
    async poll(){
      if(!R || !R.joined) return;
      const room = R;
      try{
        const r = await Net.call("poll", { after: R.after });
        if(R !== room) return;
        if(r.replaced) return UI.replaced();
        for(const x of r.msgs){ R.after = Math.max(R.after, x.id); await Net.onSignal(x.from, x.m).catch(e => console.warn("room signal:", e)); if(R !== room) return; }
        R.other = r.other; R.pollFail = 0;
        Net.watchdog();
      }catch(e){ R.pollFail = (R.pollFail || 0) + 1; if(e.code === "unauthenticated"){ UI.leave(); A().toast("Please sign in again."); return; } }
      UI.paintLink();
      R.pollT = setTimeout(Net.poll, R.up ? SLOW : FAST);
    },
    async onSignal(from, m){
      if(m.t === "bye"){ if(from === R.peerCid || !R.peerCid) Net.peerGone(); return; }
      if(R.side === "teacher"){
        if(m.t === "hello"){ if(m.re && R.pc && R.peerCid === from && !Net.dead()) return; return Net.start(from); }
        if(!R.pc || from !== R.peerCid || m.ep !== R.ep) return;
        if(m.t === "answer"){ if(R.pc.signalingState !== "have-local-offer") return; await R.pc.setRemoteDescription({ type: "answer", sdp: m.sdp }); return Net.flushIce(); }
      } else {
        if(m.t === "hello") return Net.send({ t: "hello", re: 1 }, from);
        if(m.t === "offer"){
          if(!R.pc || R.ep !== m.ep || Net.dead()){ Net.drop(); R.ep = m.ep; Net.make(from); }
          await R.pc.setRemoteDescription({ type: "offer", sdp: m.sdp });
          Net.lines(R.pc.getTransceivers());
          await R.pc.setLocalDescription(await R.pc.createAnswer());
          await Net.send({ t: "answer", ep: m.ep, sdp: R.pc.localDescription.sdp }, from);
          return Net.flushIce();
        }
      }
      if(m.t === "ice" && R.pc && m.ep === R.ep){ R.iceIn.push(...m.list); if(R.pc.remoteDescription) await Net.flushIce(); }
    },
    async flushIce(){ const l = R.iceIn.splice(0); for(const c of l) await R.pc.addIceCandidate(c).catch(() => {}); },
    dead(){ return !R.pc || ["failed", "closed"].includes(R.pc.connectionState); },
    drop(){ if(R.pc){ const p = R.pc; R.pc = null; p.onconnectionstatechange = p.onicecandidate = null; try{ p.close(); }catch(e){} } R.ch = {}; R.tx = null; R.iceIn = []; if(R.up){ R.up = false; UI.onDown(); } },
    make(peer){
      R.peerCid = peer; R.iceIn = [];
      const pc = R.pc = new RTCPeerConnection({ iceServers: R.ice, bundlePolicy: "max-bundle" });
      R.startedAt = Date.now();
      let out = [], t = null;
      pc.onicecandidate = e => { if(!e.candidate) return; out.push(e.candidate.toJSON()); clearTimeout(t); t = setTimeout(() => { if(R && R.pc === pc) Net.send({ t: "ice", ep: R.ep, list: out.splice(0) }, peer); }, 180); };
      pc.onconnectionstatechange = () => {
        if(!R || R.pc !== pc) return; const s = pc.connectionState;
        if(s === "connected"){ R.tries = 0; R.lostAt = 0; Net.quality(); }
        if((s === "disconnected" || s === "failed") && !R.lostAt){ R.lostAt = Date.now(); clearTimeout(R.pollT); R.up = false; Net.poll(); }
        UI.paintLink();
      };
      ["ctl", "cur", "file"].forEach((n, i) => {
        const ch = pc.createDataChannel(n, n === "cur" ? { negotiated: true, id: i, ordered: false, maxRetransmits: 0 } : { negotiated: true, id: i });
        ch.binaryType = "arraybuffer"; R.ch[n] = ch;
        ch.onmessage = e => { if(R && R.pc === pc) n === "file" ? Files.onData(e.data) : Net.onData(e.data); };
        if(n === "ctl") ch.onopen = () => { if(R && R.pc === pc){ R.up = true; R.parts = {}; UI.onUp(); } };
      });
      return pc;
    },
    lines(ts){
      R.tx = { mic: ts[0], cam: ts[1], scr: ts[2], sca: ts[3] };
      ts.slice(0, 4).forEach(t => { try{ if(t.direction !== "sendrecv") t.direction = "sendrecv"; }catch(e){} });
      R.remote.cam = new MediaStream([ts[1].receiver.track]); R.remote.scr = new MediaStream([ts[2].receiver.track]);
      R.remote.snd = new MediaStream([ts[0].receiver.track]); R.remote.sca = new MediaStream([ts[3].receiver.track]);
      Net.tracks(); UI.bindRemote();
    },
    tracks(){
      if(!R.tx) return; const L = R.local;
      const set = (k, tr) => { const s = R.tx[k].sender; if(s.track !== (tr || null)) s.replaceTrack(tr || null).catch(() => {}); };
      set("mic", L.mic); set("cam", R.camOn ? L.cam : null); set("scr", L.scr); set("sca", L.sca);
    },
    async start(peer){
      Net.drop(); R.ep = uid(); const pc = Net.make(peer);
      Net.lines([pc.addTransceiver("audio", { direction: "sendrecv" }), pc.addTransceiver("video", { direction: "sendrecv" }), pc.addTransceiver("video", { direction: "sendrecv" }), pc.addTransceiver("audio", { direction: "sendrecv" })]);
      await Net.offer(pc);
      UI.paintLink();
    },
    async offer(pc, restart){ await pc.setLocalDescription(await pc.createOffer(restart ? { iceRestart: true } : {})); await Net.send({ t: "offer", ep: R.ep, sdp: pc.localDescription.sdp }, R.peerCid); },
    /* the teacher's side repairs a lost connection: first a quick restart, then a fresh start */
    watchdog(){
      if(R.up && !R.lostAt) return;
      const now = Date.now();
      if(!R.other){ if(R.pc && now - (R.lostAt || R.startedAt) > 20000) Net.peerGone(); return; }
      if(R.side !== "teacher") return;
      if(!R.pc || R.peerCid !== R.other) return void (now - (R.askAt || 0) > 5000 && (R.askAt = now, Net.send({ t: "hello" })));
      if(R.lostAt && now - R.lostAt > 2500 && !R.restarted){ R.restarted = now; Net.offer(R.pc, true).catch(() => {}); return; }
      if(now - Math.max(R.startedAt, R.restarted || 0) > 14000){ R.tries = (R.tries || 0) + 1; R.lostAt = 0; R.restarted = 0; Net.start(R.other).catch(() => {}); }
    },
    peerGone(){ Net.drop(); R.peerCid = null; R.lostAt = 0; R.restarted = 0; UI.onGone(); },
    /* messages: JSON, cut into parts when long */
    tell(o){
      const c = R && R.ch.ctl; if(!c || c.readyState !== "open") return false;
      const s = JSON.stringify(o);
      try{
        if(s.length <= CHUNK) c.send(s);
        else { const id = uid().slice(0, 6), n = Math.ceil(s.length / CHUNK); for(let i = 0; i < n; i++) c.send(JSON.stringify({ t: "_", id, i, n, s: s.slice(i * CHUNK, (i + 1) * CHUNK) })); }
        return true;
      }catch(e){ return false; }
    },
    blink(o){ const c = R && R.ch.cur; if(c && c.readyState === "open" && c.bufferedAmount < 20000) try{ c.send(JSON.stringify(o)); }catch(e){} },
    onData(raw){
      let m; try{ m = JSON.parse(raw); }catch(e){ return; }
      if(m.t === "_"){ const p = R.parts[m.id] || (R.parts[m.id] = []); p[m.i] = m.s; if(m.i === m.n - 1){ delete R.parts[m.id]; Net.onData(p.join("")); } return; }
      const f = ON[m.t]; if(f) try{ f(m); }catch(e){ console.warn("room message " + m.t + ":", e); }
    },
    /* the camera needs less when it is a small tile, and gives way first when the internet is slow */
    quality(){
      if(!R || !R.tx) return;
      const small = R.stage !== "talk", low = R.poor || store.get("low") === "1";
      const put = (tx, o) => { try{ const p = tx.sender.getParameters(); if(!p.encodings || !p.encodings.length) return; Object.assign(p.encodings[0], o); tx.sender.setParameters(p).catch(() => {}); }catch(e){} };
      put(R.tx.mic, { maxBitrate: 48000, priority: "high", networkPriority: "high" });
      put(R.tx.cam, low ? { maxBitrate: 180000, scaleResolutionDownBy: 3, maxFramerate: 15 } : small ? { maxBitrate: 420000, scaleResolutionDownBy: 2, maxFramerate: 24 } : { maxBitrate: 1800000, scaleResolutionDownBy: 1, maxFramerate: 30 });
      put(R.tx.scr, { maxBitrate: low ? 900000 : 2800000, maxFramerate: 15 });
    },
    async stats(){
      if(!R || !R.pc || !R.up) return;
      const pc = R.pc, st = await pc.getStats().catch(() => null); if(!st || !R || R.pc !== pc) return;
      let rtt = null, relay = false, lost = 0, got = 0;
      st.forEach(x => {
        if(x.type === "candidate-pair" && x.nominated && x.state === "succeeded"){ if(x.currentRoundTripTime != null) rtt = Math.round(x.currentRoundTripTime * 1000); const c = st.get(x.localCandidateId); relay = !!c && c.candidateType === "relay"; }
        if(x.type === "inbound-rtp"){ lost += x.packetsLost || 0; got += x.packetsReceived || 0; }
      });
      const p = R.lastNet || { lost, got }, dl = Math.max(0, lost - p.lost), dg = Math.max(0, got - p.got), loss = dl + dg > 20 ? dl / (dl + dg) : 0;
      R.lastNet = { lost, got };
      const level = rtt == null ? 0 : rtt < 130 && loss < 0.03 ? 3 : rtt < 280 && loss < 0.08 ? 2 : 1;
      R.net = { rtt, loss, relay, level };
      R.bad = level === 1 ? (R.bad || 0) + 1 : level === 3 ? Math.min(R.bad || 0, 0) - 1 : R.bad || 0;
      if(!R.poor && R.bad >= 4){ R.poor = true; Net.quality(); UI.note("The internet is slow, so the video quality is lower for now. The sound stays clear."); }
      else if(R.poor && R.bad <= -8){ R.poor = false; Net.quality(); }
      UI.paintLink();
    }
  };

  /* ================================================================== MEDIA */
  const Media = {
    want(kind){
      const id = store.get(kind), dev = id ? { deviceId: { ideal: id } } : {};
      return kind === "mic" ? Object.assign({ echoCancellation: true, noiseSuppression: true, autoGainControl: true }, dev)
        : Object.assign({ width: { ideal: PHONE() ? 640 : 1280 }, height: { ideal: PHONE() ? 480 : 720 }, frameRate: { ideal: 30, max: 30 } }, id ? dev : { facingMode: "user" });
    },
    async get(kind){
      if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){ R.err[kind] = "This browser can't make video calls. Please open the site in Chrome, Edge or Safari."; return false; }
      try{
        const s = await navigator.mediaDevices.getUserMedia(kind === "mic" ? { audio: Media.want("mic") } : { video: Media.want("cam") }), tr = s.getTracks()[0];
        if(!R){ tr.stop(); return false; }
        const old = R.local[kind]; if(old) old.stop();
        R.local[kind] = tr; R.err[kind] = "";
        if(kind === "cam") tr.contentHint = "motion";
        tr.onended = () => { if(R && R.local[kind] === tr){ R.local[kind] = null; if(kind === "cam") R.camOn = false; else R.micOn = false; Media.changed(); } };
        if(kind === "mic") Media.meter(tr);
        return true;
      }catch(e){
        const what = kind === "mic" ? "microphone" : "camera", n = e && e.name;
        R.err[kind] = n === "NotAllowedError" ? "The " + what + " is blocked. Click the lock or camera sign next to the web address, allow it, and try again."
          : n === "NotFoundError" || n === "OverconstrainedError" ? "No " + what + " was found on this device."
          : n === "NotReadableError" ? "Another app is using the " + what + ". Close it and try again." : "The " + what + " couldn't start.";
        return false;
      }
    },
    meter(tr){
      try{
        const ac = R.ac || (R.ac = new (window.AudioContext || window.webkitAudioContext)()); if(R.an) R.an.src.disconnect();
        const an = ac.createAnalyser(), src = ac.createMediaStreamSource(new MediaStream([tr])); an.fftSize = 512; src.connect(an); R.an = { an, src, buf: new Uint8Array(an.fftSize) };
      }catch(e){}
    },
    level(){ if(!R.an) return 0; R.an.an.getByteTimeDomainData(R.an.buf); let m = 0; for(const v of R.an.buf) m = Math.max(m, Math.abs(v - 128)); return m / 128; },
    async setMic(on){
      if(on && !R.local.mic && !(await Media.get("mic"))) { UI.note(R.err.mic); on = false; }
      if(!R) return; R.micOn = on; if(R.local.mic) R.local.mic.enabled = on; Media.changed();
    },
    async setCam(on){
      if(on && !R.local.cam && !(await Media.get("cam"))) { UI.note(R.err.cam); on = false; }
      if(!R) return; if(!on && R.local.cam){ const t = R.local.cam; R.local.cam = null; t.onended = null; t.stop(); }   // the camera light really goes off
      R.camOn = on; Media.changed();
    },
    changed(){ Net.tracks(); UI.paintMe(); UI.paintBar(); Media.tell(); },
    tell(){ if(R) Net.tell({ t: "st", mic: R.micOn, cam: R.camOn && !!R.local.cam, scr: !!R.local.scr, hand: R.hand, rec: !!R.rec, name: R.myName }); },
    async share(){
      if(R.local.scr) return Media.unshare();
      let s; try{ s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 30 } }, audio: true }); }catch(e){ if(e && e.name !== "NotAllowedError") UI.note("The screen couldn't be shared."); return; }
      if(!R) return s.getTracks().forEach(t => t.stop());
      const v = s.getVideoTracks()[0], a = s.getAudioTracks()[0] || null;
      v.contentHint = "detail"; R.local.scr = v; R.local.sca = a; v.onended = Media.unshare;
      R.scrFrom = "me"; Media.changed(); Net.quality(); UI.setStage("screen");
    },
    unshare(){ if(!R || !R.local.scr) return; [R.local.scr, R.local.sca].forEach(t => { if(t){ t.onended = null; t.stop(); } }); R.local.scr = R.local.sca = null; Media.changed(); if(R.stage === "screen") UI.setStage("talk"); },
    stop(){ Object.values(R.local).forEach(t => { if(t){ t.onended = null; t.stop(); } }); R.local = {}; }
  };

  /* ================================================================== MIRROR (student's side)
     Sends the frame's page as a tree of numbered nodes, then only what changed. */
  function Mirror(win, tell){
    const doc = win.document, ids = new WeakMap(), nodes = new Map(), canv = new Map(), SKIP = { SCRIPT: 1, NOSCRIPT: 1, LINK: 1, META: 1, TITLE: 1 };
    const fixed = new Set(doc.querySelectorAll("style"));   // the page's own styles: the teacher already has them
    let next = 1, kids = new Set(), attrs = new Map(), texts = new Set(), timer = null, stopped = false, vals = new Map(), paused = false;
    const idOf = n => { let i = ids.get(n); if(!i){ i = next++; ids.set(n, i); } return i; };
    const okNode = n => n.nodeType === 3 || (n.nodeType === 1 && !SKIP[n.nodeName.toUpperCase()] && !fixed.has(n));
    const valOf = n => n.type === "checkbox" || n.type === "radio" ? (n.checked ? 1 : 0) : n.type === "file" ? "" : n.value;
    function pack(n){
      const id = idOf(n); nodes.set(id, n);
      if(n.nodeType === 3) return { i: id, x: n.nodeValue };
      const o = { i: id, g: n.localName }, a = {}; let any = false;
      if(n.namespaceURI !== "http://www.w3.org/1999/xhtml") o.s = n.namespaceURI === "http://www.w3.org/2000/svg" ? 1 : 2;
      for(const t of n.attributes) if(!/^on/i.test(t.name)){ a[t.name] = t.value; any = true; }
      if(any) o.a = a;
      if(/^(input|select|textarea)$/.test(o.g)){ o.v = valOf(n); vals.set(n, o.v); }
      if(o.g === "canvas") canv.set(n, "");
      if(n.scrollTop || n.scrollLeft) o.sc = [n.scrollLeft, n.scrollTop];
      if(o.g === "iframe" || o.g === "video") return o;
      const c = []; for(const k of n.childNodes) if(okNode(k)) c.push(pack(k)); if(c.length) o.c = c;
      return o;
    }
    const size = () => [win.innerWidth, win.innerHeight, win.scrollX, win.scrollY];
    const rootAttrs = () => { const a = {}; for(const t of doc.documentElement.attributes) a[t.name] = t.value; return a; };
    function snapshot(){
      kids.clear(); attrs.clear(); texts.clear(); nodes.clear(); canv.clear(); vals.clear(); paused = false;
      const css = Array.from(doc.head.querySelectorAll("style")).filter(s => !fixed.has(s)).map(s => s.textContent);
      tell({ t: "ms", root: rootAttrs(), body: pack(doc.body), sz: size(), css });
    }
    function flush(){
      timer = null; if(stopped) return;
      if(R.ch.ctl && R.ch.ctl.bufferedAmount > 3e6){ paused = true; kids.clear(); attrs.clear(); texts.clear(); later(400); return; }
      if(paused) return snapshot();
      const out = { t: "md" }, K = [];
      kids.forEach(p => { if(!p.isConnected || !nodes.has(ids.get(p)) ) return; const l = []; for(const k of p.childNodes) if(okNode(k)){ const i = ids.get(k); l.push(i && nodes.has(i) ? i : pack(k)); } K.push([ids.get(p), l]); });
      const At = []; attrs.forEach((set, n) => { const i = ids.get(n); if(n === doc.documentElement){ out.root = rootAttrs(); return; } if(!nodes.has(i) || !n.isConnected) return; set.forEach(k => { if(!/^on/i.test(k)) At.push([i, k, n.getAttribute(k)]); }); });
      const T = []; texts.forEach(n => { const i = ids.get(n); if(nodes.has(i) && n.isConnected) T.push([i, n.nodeValue]); });
      const V = []; vals.forEach((v, n) => { if(!n.isConnected){ vals.delete(n); return; } const w = valOf(n); if(w !== v){ vals.set(n, w); V.push([ids.get(n), w]); } });
      kids.clear(); attrs.clear(); texts.clear();
      if(K.length){ out.k = K; nodes.forEach((n, i) => { if(!n.isConnected) nodes.delete(i); }); }
      if(At.length) out.a = At; if(T.length) out.x = T; if(V.length) out.v = V;
      if(out.k || out.a || out.x || out.v || out.root) tell(out);
    }
    function later(ms){ if(!timer) timer = setTimeout(flush, ms == null ? 40 : ms); }
    const mo = new MutationObserver(list => {
      for(const m of list){
        if(m.type === "childList") kids.add(m.target); else if(m.type === "characterData") texts.add(m.target);
        else { let s = attrs.get(m.target); if(!s) attrs.set(m.target, s = new Set()); s.add(m.attributeName); }
      }
      later();
    });
    mo.observe(doc.body, { childList: true, characterData: true, attributes: true, subtree: true }); mo.observe(doc.documentElement, { attributes: true });
    const onVal = () => later(), onScroll = e => { const n = e.target; if(n === doc) Net.blink({ t: "sc", i: 0, x: win.scrollX, y: win.scrollY }); else if(ids.has(n)) Net.blink({ t: "sc", i: ids.get(n), x: n.scrollLeft, y: n.scrollTop }); };
    const onSize = () => tell({ t: "sz", sz: size() });
    doc.addEventListener("input", onVal, true); doc.addEventListener("change", onVal, true); doc.addEventListener("scroll", onScroll, true); win.addEventListener("resize", onSize);
    // canvases (3D shapes and a few games): sent as small pictures when they change; scroll and values are re-checked too
    const cvT = setInterval(() => {
      canv.forEach((last, c) => {
        if(!c.isConnected){ canv.delete(c); return; } if(!c.width || !c.height || !c.offsetWidth) return;
        try{
          let src = c; const k = Math.min(1, 900 / Math.max(c.width, c.height)); if(k < 1){ src = doc.createElement("canvas"); src.width = c.width * k; src.height = c.height * k; src.getContext("2d").drawImage(c, 0, 0, src.width, src.height); }
          const u = src.toDataURL("image/webp", 0.72); if(u !== last){ canv.set(c, u); tell({ t: "cv", i: ids.get(c), w: c.width, h: c.height, u }); }
        }catch(e){ canv.delete(c); }
      });
    }, 140), slowT = setInterval(() => { later(); Net.blink({ t: "sc", i: 0, x: win.scrollX, y: win.scrollY }); }, 900);
    // animations started from code (not from CSS) are repeated on the teacher's copy
    const an0 = win.Element.prototype.animate;
    if(an0) win.Element.prototype.animate = function(k, o){ const i = ids.get(this); if(i && !stopped) setTimeout(() => { flush(); try{ tell({ t: "an", i, k: JSON.parse(JSON.stringify(k)), o: typeof o === "object" ? { duration: o.duration, easing: o.easing, fill: o.fill, delay: o.delay, iterations: o.iterations === Infinity ? 1e6 : o.iterations } : o }); }catch(e){} }, 0); return an0.apply(this, arguments); };
    snapshot();
    return { snapshot, node: i => nodes.get(i), stop(){ stopped = true; mo.disconnect(); clearTimeout(timer); clearInterval(cvT); clearInterval(slowT); if(an0) win.Element.prototype.animate = an0;
      doc.removeEventListener("input", onVal, true); doc.removeEventListener("change", onVal, true); doc.removeEventListener("scroll", onScroll, true); win.removeEventListener("resize", onSize); } };
  }

  /* the teacher's clicks and keys, repeated inside the student's frame */
  function Remote(win){
    const doc = win.document, PID = 9071, EP = win.Element.prototype, cap0 = EP.setPointerCapture, rel0 = EP.releasePointerCapture, has0 = EP.hasPointerCapture;
    let cap = null, down = null;
    EP.setPointerCapture = function(p){ if(p === PID){ cap = this; return; } return cap0.call(this, p); };
    EP.releasePointerCapture = function(p){ if(p === PID){ cap = null; return; } return rel0.call(this, p); };
    EP.hasPointerCapture = function(p){ return p === PID ? cap === this : has0.call(this, p); };
    const fire = (el, type, x, y, btns) => {
      const o = { bubbles: true, cancelable: true, composed: true, view: win, clientX: x, clientY: y, screenX: x, screenY: y, button: type.endsWith("move") ? -1 : 0, buttons: btns };
      return el.dispatchEvent(/^pointer/.test(type) ? new win.PointerEvent(type, Object.assign(o, { pointerId: PID, pointerType: "mouse", isPrimary: true, pressure: btns ? 0.5 : 0 })) : new win.MouseEvent(type, Object.assign(o, { button: 0, detail: 1 })));
    };
    const at = m => { let el = m.i && R.mirror && R.mirror.node(m.i), x = m.x * win.innerWidth, y = m.y * win.innerHeight; if(el && el.nodeType === 1 && el.isConnected && m.k !== "move"){ const r = el.getBoundingClientRect(); x = r.left + m.rx * r.width; y = r.top + m.ry * r.height; } else el = doc.elementFromPoint(x, y); return { el: el || doc.body, x, y }; };
    return {
      ptr(m){
        const p = at(m), t = cap && m.k !== "down" ? cap : p.el;
        if(m.k === "down"){
          down = p.el; fire(t, "pointerdown", p.x, p.y, 1); fire(t, "mousedown", p.x, p.y, 1);
          const f = p.el.closest("input,textarea,button,select,[tabindex]"); if(f && f.focus) f.focus({ preventScroll: true }); else if(doc.activeElement && doc.activeElement !== doc.body) doc.activeElement.blur();
          if(f && f.type === "range"){ const r = f.getBoundingClientRect(), a = +f.min || 0, b = f.max === "" ? 100 : +f.max, st = +f.step || 1; f.value = a + Math.round(clamp((p.x - r.left) / r.width, 0, 1) * (b - a) / st) * st; f.dispatchEvent(new win.Event("input", { bubbles: true })); f.dispatchEvent(new win.Event("change", { bubbles: true })); }
          if(f && f.localName === "select" && f.options.length){ f.selectedIndex = (f.selectedIndex + 1) % f.options.length; f.dispatchEvent(new win.Event("input", { bubbles: true })); f.dispatchEvent(new win.Event("change", { bubbles: true })); }
        } else if(m.k === "move"){ fire(t, "pointermove", p.x, p.y, down ? 1 : 0); fire(t, "mousemove", p.x, p.y, down ? 1 : 0); }
        else if(m.k === "up"){
          fire(t, "pointerup", p.x, p.y, 0); fire(t, "mouseup", p.x, p.y, 0); cap = null;
          let c = down; while(c && !c.contains(p.el)) c = c.parentElement; down = null; if(c && c.isConnected) fire(c === p.el || c.contains(p.el) ? p.el : c, "click", p.x, p.y, 0);
        }
      },
      key(m){
        const el = doc.activeElement && doc.activeElement !== doc.documentElement ? doc.activeElement : doc.body, o = { key: m.key, code: m.code, bubbles: true, cancelable: true, composed: true, view: win, shiftKey: !!m.sh };
        const go = el.dispatchEvent(new win.KeyboardEvent("keydown", o)), box = /^(input|textarea)$/.test(el.localName) && !/^(checkbox|radio|range|button|submit|file)$/.test(el.type) && !el.disabled && !el.readOnly;
        if(go && box && el.isConnected){
          let v = el.value, a = v.length, b = a; try{ if(el.selectionStart != null){ a = el.selectionStart; b = el.selectionEnd; } }catch(e){}
          const put = (s, i, j) => { el.value = v.slice(0, i) + s + v.slice(j); try{ el.setSelectionRange(i + s.length, i + s.length); }catch(e){} el.dispatchEvent(new win.Event("input", { bubbles: true })); };
          if(m.key.length === 1) put(m.key, a, b); else if(m.key === "Backspace"){ if(a !== b) put("", a, b); else if(a) put("", a - 1, a); } else if(m.key === "Delete") put("", a, a === b ? b + 1 : b);
          else if(m.key === "Enter" && el.localName === "textarea") put("\n", a, b);
        } else if(go && (m.key === "Enter" || m.key === " ") && /^(button|a)$/.test(el.localName)) el.click();
        el.dispatchEvent(new win.KeyboardEvent("keyup", o));
      },
      wheel(m){ let el = at(m).el; while(el && el !== doc.body){ const s = win.getComputedStyle(el); if(/(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 2) break; el = el.parentElement; } (el && el !== doc.body ? el : win).scrollBy(m.dx, m.dy); },
      stop(){ EP.setPointerCapture = cap0; EP.releasePointerCapture = rel0; EP.hasPointerCapture = has0; }
    };
  }

  /* ================================================================== the teacher's live copy
     A frame without scripts: it can only show what it is given. */
  const Copy = {
    async build(){
      const box = R.$(".rm-act"); box.innerHTML = '<iframe class="rm-copy" title="The student\'s activity" sandbox="allow-same-origin" tabindex="-1"></iframe><div class="rm-glass" tabindex="0" aria-label="The student\'s activity. Click and type here to help."></div>';
      const f = R.copyF = box.querySelector("iframe"); R.copyN = new Map();
      await new Promise(ok => { f.onload = ok; f.srcdoc = "<!doctype html><html><head></head><body></body></html>"; });
      if(!R || R.copyF !== f) return;
      const d = f.contentDocument; document.querySelectorAll("style,link[rel=stylesheet]").forEach(s => { if(s.id !== "room-css") d.head.appendChild(d.importNode(s, true)); });
      const x = d.createElement("style"); x.textContent = "html{overflow:hidden!important}.rm-inert{display:grid;place-items:center;min-height:180px;padding:16px;border-radius:14px;background:#16214A;color:#fff;font:600 16px/1.4 Onest,sans-serif;text-align:center}"; d.head.appendChild(x);
      Copy.glass(box.querySelector(".rm-glass"));
      R.copyReady = true; Net.tell({ t: "snap" });
    },
    make(o){
      const d = R.copyF.contentDocument; let n;
      if(o.x != null && !o.g) n = d.createTextNode(o.x);
      else if(/^(script|link|meta|base|object|embed)$/i.test(o.g)) n = d.createElement("i");
      else if(o.g === "iframe" || o.g === "video"){ n = d.createElement("div"); n.className = "rm-inert"; n.textContent = "A video is playing on the student's screen."; }
      else {
        n = o.s ? d.createElementNS(o.s === 1 ? "http://www.w3.org/2000/svg" : "http://www.w3.org/1998/Math/MathML", o.g) : d.createElement(o.g);
        for(const k in o.a || {}) Copy.attr(n, k, o.a[k]);
        (o.c || []).forEach(c => n.appendChild(Copy.make(c)));
        if(o.v != null) Copy.val(n, o.v);
        if(o.sc) setTimeout(() => { n.scrollLeft = o.sc[0]; n.scrollTop = o.sc[1]; }, 30);
      }
      R.copyN.set(o.i, n); return n;
    },
    attr(n, k, v){ if(/^on/i.test(k) || (/^(href|src|action|formaction|xlink:href)$/i.test(k) && /^\s*javascript:/i.test(v || "")) || k === "autofocus") return; try{ if(v == null) n.removeAttribute(k); else n.setAttribute(k, v); }catch(e){} },
    val(n, v){ if(n.type === "checkbox" || n.type === "radio") n.checked = !!v; else try{ n.value = v; }catch(e){} },
    root(a){ const h = R.copyF.contentDocument.documentElement; Array.from(h.attributes).forEach(t => { if(!(t.name in a)) h.removeAttribute(t.name); }); for(const k in a) Copy.attr(h, k, a[k]); },
    snap(m){
      if(!R.copyReady) return; const d = R.copyF.contentDocument; R.copyN.clear(); Copy.root(m.root);
      d.head.querySelectorAll("style[data-x]").forEach(s => s.remove()); (m.css || []).forEach(c => { const s = d.createElement("style"); s.dataset.x = 1; s.textContent = c; d.head.appendChild(s); });
      const b = Copy.make(m.body); d.documentElement.replaceChild(b, d.body); Copy.size(m.sz); R.box.classList.add("act-live");
    },
    diff(m){
      if(!R.copyReady || !R.copyN.size) return; const N = R.copyN;
      if(m.root) Copy.root(m.root);
      (m.k || []).forEach(([i, l]) => { const p = N.get(i); if(!p) return; const want = l.map(c => typeof c === "number" ? N.get(c) : Copy.make(c)).filter(Boolean), keep = new Set(want);
        Array.from(p.childNodes).forEach(c => { if(!keep.has(c)) c.remove(); });
        want.forEach((c, j) => { if(p.childNodes[j] !== c) p.insertBefore(c, p.childNodes[j] || null); }); });
      (m.a || []).forEach(([i, k, v]) => { const n = N.get(i); if(n && n.setAttribute && !n.classList.contains("rm-inert")) Copy.attr(n, k, v); });
      (m.x || []).forEach(([i, v]) => { const n = N.get(i); if(n) n.nodeValue = v; });
      (m.v || []).forEach(([i, v]) => { const n = N.get(i); if(n) Copy.val(n, v); });
      if(m.k) N.forEach((n, i) => { if(!n.isConnected) N.delete(i); });
    },
    size(sz){ R.copySz = sz; Copy.fit(); Copy.scroll({ i: 0, x: sz[2], y: sz[3] }); },
    scroll(m){ if(!R.copyF) return; if(!m.i){ const w = R.copyF.contentWindow; if(w) w.scrollTo(m.x, m.y); } else { const n = R.copyN.get(m.i); if(n){ n.scrollLeft = m.x; n.scrollTop = m.y; } } },
    fit(){
      if(!R.copyF || !R.copySz) return; const b = R.$(".rm-act"), [w, h] = R.copySz, k = Math.min(b.clientWidth / w, b.clientHeight / h, 1.6), x = (b.clientWidth - w * k) / 2, y = (b.clientHeight - h * k) / 2;
      R.copyF.style.cssText = "width:" + w + "px;height:" + h + "px;transform:translate(" + x + "px," + y + "px) scale(" + k + ")";
      const g = b.querySelector(".rm-glass"); g.style.cssText = "left:" + x + "px;top:" + y + "px;width:" + w * k + "px;height:" + h * k + "px"; Ink.fit();
    },
    glass(g){
      const pos = e => { const r = g.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width, 0, 0.9999), clamp((e.clientY - r.top) / r.height, 0, 0.9999)]; };
      const hit = (x, y) => { const [w, h] = R.copySz || [1, 1], el = R.copyF.contentDocument.elementFromPoint(x * w, y * h); if(!el) return {}; let i = 0; for(const [k, n] of R.copyN) if(n === el){ i = k; break; } const r = el.getBoundingClientRect(); return { i, rx: r.width ? (x * w - r.left) / r.width : 0, ry: r.height ? (y * h - r.top) / r.height : 0 }; };
      let down = false, last = 0;
      const say = (k, e) => { const [x, y] = pos(e); Net.tell(Object.assign({ t: "ptr", k, x, y }, k === "move" ? {} : hit(x, y))); };
      g.addEventListener("pointerdown", e => { if(e.button) return; e.preventDefault(); g.focus({ preventScroll: true }); g.setPointerCapture(e.pointerId); down = true; say("down", e); });
      g.addEventListener("pointermove", e => { if(performance.now() - last < 32) return; last = performance.now(); if(down) say("move", e); });
      const up = e => { if(down){ down = false; say("up", e); } }; g.addEventListener("pointerup", up); g.addEventListener("pointercancel", up);
      g.addEventListener("wheel", e => { e.preventDefault(); const [x, y] = pos(e); Net.tell(Object.assign({ t: "whl", x, y, dx: e.deltaX, dy: e.deltaMode ? e.deltaY * 30 : e.deltaY }, hit(x, y))); }, { passive: false });
      g.addEventListener("keydown", e => { if(e.ctrlKey || e.metaKey || e.altKey || e.key === "Tab" || e.key === "Escape") return; e.preventDefault(); e.stopPropagation(); Net.tell({ t: "key", key: e.key, code: e.code, sh: e.shiftKey }); });
    }
  };

  /* ================================================================== the student's frame */
  const Frame = {
    load(){
      if(R.frameP) return R.frameP;
      R.frameP = new Promise((ok, no) => {
        const f = R.frameEl = document.createElement("iframe"); f.className = "rm-frame"; f.title = "Activity"; f.allow = "autoplay; fullscreen"; f.src = "/?room-frame=1";
        R.$(".rm-act").appendChild(f);
        const t0 = Date.now(), wait = setInterval(() => { if(!R){ clearInterval(wait); return; } let w = null; try{ w = f.contentWindow.TMFrame; }catch(e){} if(w){ clearInterval(wait); w.ready ? ok(f.contentWindow) : no(new Error("not signed in")); } else if(Date.now() - t0 > 40000){ clearInterval(wait); no(new Error("slow")); } }, 120);
      }).catch(e => { if(R){ if(R.frameEl) R.frameEl.remove(); R.frameP = null; } throw e; });
      return R.frameP;
    },
    async open(a){
      R.act = a; const n = R.actN = (R.actN || 0) + 1; UI.paintTop();
      R.box.classList.add("act-wait");
      try{
        const w = await Frame.load(); if(!R || n !== R.actN) return;
        await w.TMFrame.open(a); if(!R || n !== R.actN) return;
        if(!R.remoteIn) R.remoteIn = Remote(w);
        if(!R.mirror) R.mirror = Mirror(w, Net.tell); else R.mirror.snapshot();
        Net.tell({ t: "actok" });
      }catch(e){ console.warn("activity:", e); Net.tell({ t: "actbad" }); UI.note("The activity couldn't open. Check your internet connection."); }
      if(R) R.box.classList.remove("act-wait");
    },
    close(){ R.act = null; R.actN = (R.actN || 0) + 1; if(R.mirror){ R.mirror.stop(); R.mirror = null; } if(R.frameP) R.frameP.then(w => { if(R && !R.act) w.TMFrame.close(); }, () => {}); Frame.lock(false); },
    lock(on){ R.box.classList.toggle("act-lock", !!on); }
  };

  /* ================================================================== BOARD
     The same board as on the site (boards/{student}), but every line travels while it is being drawn. */
  const Board = {
    init(){
      const B = R.B = { s: [], live: {}, mine: [], tool: "pen", c: A().BCOLORS[0], w: 5, bg: "grid" }, w = R.$(".rm-board");
      const tb = (k, t) => '<button data-bt="' + k + '" title="' + t + '" aria-label="' + t + '">' + icon(k) + '</button>';
      w.innerHTML = '<div class="rm-btools">' + tb("pen", "Pen") + tb("hl", "Highlighter") + tb("line", "Line") + tb("rect", "Rectangle") + tb("circle", "Circle") + tb("text", "Text") + tb("point", "Point on a graph") + tb("eraser", "Eraser") + '<i></i>' +
        A().BCOLORS.map((c, i) => '<button class="rm-c" data-bc="' + c + '" style="--c:' + c + '" aria-label="' + ["Black", "Red", "Blue", "Green", "Orange", "Purple"][i] + '"></button>').join("") +
        '<i></i><select class="rm-bw" aria-label="Line thickness"><option value="3">Thin</option><option value="5" selected>Medium</option><option value="10">Thick</option></select>' +
        '<select class="rm-bg" aria-label="Paper"><option value="grid">Graph paper</option><option value="dots">Dots</option><option value="lines">Lines</option><option value="axes">Coordinate plane</option><option value="blank">Blank</option></select><i></i>' +
        '<button data-ba="image" title="Add a picture" aria-label="Add a picture">' + icon("image") + '</button><button data-ba="undo" title="Undo" aria-label="Undo">' + icon("undo") + '</button><button data-ba="save" title="Save as a picture" aria-label="Save as a picture">' + icon("save") + '</button>' +
        (R.side === "teacher" ? '<button data-ba="trash" title="Clear the board" aria-label="Clear the board">' + icon("trash") + '</button>' : "") + '</div><div class="rm-paper"><canvas></canvas><canvas></canvas></div>';
      const cs = w.querySelectorAll("canvas"); cs.forEach(c => { c.width = A().BW; c.height = A().BH; }); B.base = cs[0].getContext("2d"); B.top = cs[1].getContext("2d"); B.cv = cs[1];
      A().onBoardImage(() => { if(!R || R.B !== B) return false; Board.draw(); });
      w.addEventListener("click", e => {
        const b = e.target.closest("button"); if(!b) return;
        if(b.dataset.bt){ B.tool = b.dataset.bt; if(B.tool === "point" && B.bg !== "axes") Board.paper("axes", true); }
        else if(b.dataset.bc){ B.c = b.dataset.bc; if(B.tool === "eraser") B.tool = "pen"; }
        else if(b.dataset.ba) Board.act(b.dataset.ba, b);
        Board.marks();
      });
      w.querySelector(".rm-bw").onchange = e => { B.w = +e.target.value; };
      w.querySelector(".rm-bg").onchange = e => Board.paper(e.target.value, true);
      Board.hand(B.cv); Board.marks(); Board.draw(); Board.loadSaved();
    },
    async loadSaved(){ const B = R.B; try{ const [l, m] = await Promise.all([Store.getStrokes(R.sid), Store.getBoardMeta(R.sid)]); if(!R || R.B !== B) return; const have = new Set(B.s.map(x => x.id)); B.s = l.filter(x => !have.has(x.id) && !(B.gone || {})[x.id]).concat(B.s); if(m && m.bg) Board.paper(m.bg); Board.draw(); }catch(e){} },
    marks(){ R.box.querySelectorAll(".rm-board [data-bt]").forEach(b => b.classList.toggle("on", b.dataset.bt === R.B.tool)); R.box.querySelectorAll(".rm-board [data-bc]").forEach(b => b.classList.toggle("on", b.dataset.bc === R.B.c)); R.B.cv.style.cursor = R.B.tool === "eraser" ? "cell" : R.B.tool === "text" ? "text" : "crosshair"; },
    draw(){ const B = R.B; A().drawBg(B.base, B.bg); ["img", "", "pt"].forEach(k => B.s.forEach(s => { if((s.t === "img" || s.t === "pt" ? s.t : "") === k) A().drawStroke(B.base, s); })); },
    over(){ const B = R.B; B.top.clearRect(0, 0, A().BW, A().BH); Object.values(B.live).forEach(s => A().drawStroke(B.top, s)); },
    paper(bg, tell){ R.B.bg = bg; R.$(".rm-bg").value = bg; Board.draw(); if(tell){ Net.tell({ t: "bg", bg }); Store.setBoardMeta(R.sid, { bg }).catch(() => {}); } },
    add(s, mine){ const B = R.B; delete B.live[s.id]; if(B.s.some(x => x.id === s.id)) return; B.s.push(s); Board.draw(); Board.over();
      if(mine){ B.mine.push(s.id); Net.tell({ t: "b1", s }); const o = Object.assign({}, s); delete o.id; Store.putStroke(R.sid, s.id, o).catch(() => UI.note("The board couldn't be saved. Check your internet connection.")); } },
    del(id, mine){ const B = R.B; (B.gone = B.gone || {})[id] = 1; B.s = B.s.filter(x => x.id !== id); Board.draw(); if(mine){ Net.tell({ t: "bx", id }); Store.deleteStroke(R.sid, id).catch(() => {}); } },
    hand(cv){
      const B = R.B; let cur = null, sent = 0, last = 0, on = null;
      const pt = e => { const r = cv.getBoundingClientRect(); return [Math.round((e.clientX - r.left) * A().BW / r.width), Math.round((e.clientY - r.top) * A().BH / r.height)]; };
      const base = o => Object.assign({ id: uid(), by: R.side, at: Date.now(), c: B.c, w: B.w }, o), rub = p => B.s.filter(s => A().hitStroke(s, p[0], p[1])).forEach(s => { if(s.t !== "img" || R.side === "teacher" || s.by === R.side) Board.del(s.id, true); });
      const push = force => { if(!cur || (!force && performance.now() - last < 33)) return; last = performance.now(); if(cur.t === "pen"){ if(cur.p.length > sent){ Net.tell({ t: "b+", id: cur.id, p: cur.p.slice(sent) }); sent = cur.p.length; } } else Net.tell({ t: "b=", id: cur.id, p: cur.p }); };
      cv.addEventListener("pointerdown", e => {
        if(e.button || on != null) return; e.preventDefault(); const p = pt(e);
        if(B.tool === "text") return Board.type(p, e);
        if(B.tool === "point"){ const ax = B.bg === "axes", q = ax ? A().snapAxes(p) : p, n = B.s.filter(s => s.t === "pt").length, L = String.fromCharCode(65 + n % 26) + (n > 25 ? Math.floor(n / 26) : ""), xy = A().axesXY(q); return Board.add(base({ t: "pt", p: q, label: L + (ax ? " (" + xy[0] + ", " + xy[1] + ")" : "") }), true); }
        on = e.pointerId; cv.setPointerCapture(on);
        if(B.tool === "eraser") return rub(p);
        cur = base({ t: B.tool === "hl" ? "pen" : B.tool, p: B.tool === "pen" || B.tool === "hl" ? p : p.concat(p) }); if(B.tool === "hl"){ cur.hl = true; cur.w = B.w * 4; }
        B.live[cur.id] = cur; Net.tell({ t: "b0", s: cur }); sent = cur.p.length; Board.over();
      });
      cv.addEventListener("pointermove", e => {
        if(on !== e.pointerId) return; if(B.tool === "eraser") return rub(pt(e)); if(!cur) return;
        (cur.t === "pen" && e.getCoalescedEvents ? e.getCoalescedEvents() : [e]).forEach(x => { const p = pt(x), q = cur.p; if(cur.t === "pen"){ if(q.length < 6000 && Math.hypot(p[0] - q[q.length - 2], p[1] - q[q.length - 1]) > 2.5) q.push(p[0], p[1]); } else { q[2] = p[0]; q[3] = p[1]; } });
        Board.over(); push();
      });
      const end = e => { if(on !== e.pointerId) return; on = null; const s = cur; cur = null; if(s) Board.add(s, true); }; cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
    },
    type(p){
      const B = R.B, old = R.$(".rm-type"); if(old) old.blur();
      const t = document.createElement("textarea"), size = B.w >= 10 ? 52 : B.w >= 5 ? 36 : 26, r = B.cv.getBoundingClientRect(), k = r.width / A().BW; t.className = "rm-type"; t.rows = 1; t.maxLength = 300; t.setAttribute("aria-label", "Text on the board");
      t.style.cssText = "left:" + p[0] * k + "px;top:" + p[1] * k + "px;color:" + B.c + ";font-size:" + Math.max(16, size * k) + "px"; B.cv.parentNode.appendChild(t);
      const c = B.c; let done = false; const fin = keep => { if(done) return; done = true; const v = t.value.trim(); t.remove(); if(keep && v) Board.add({ id: uid(), t: "text", by: R.side, at: Date.now(), p, text: v, c, size }, true); };
      t.oninput = () => { t.style.height = "auto"; t.style.height = t.scrollHeight + "px"; }; t.onblur = () => fin(true); t.onkeydown = e => { e.stopPropagation(); if(e.key === "Escape") fin(false); if(e.key === "Enter" && !e.shiftKey){ e.preventDefault(); fin(true); } };
      setTimeout(() => t.focus(), 0);
    },
    act(a, btn){
      const B = R.B;
      if(a === "undo"){ let id; do id = B.mine.pop(); while(id && !B.s.some(s => s.id === id)); if(id) Board.del(id, true); }
      if(a === "save"){ const l = document.createElement("a"); l.download = "lesson-board-" + new Date().toISOString().slice(0, 10) + ".png"; l.href = B.base.canvas.toDataURL("image/png"); l.click(); }
      if(a === "image") pickFile("image/*", f => Board.image(f));
      if(a === "trash"){ if(!btn.classList.contains("sure")){ btn.classList.add("sure"); btn.title = "Press again to clear everything"; UI.note("Press the bin again to clear the whole board."); setTimeout(() => btn.classList.remove("sure"), 3500); return; } btn.classList.remove("sure"); Board.wipe(); Net.tell({ t: "bc" }); Store.clearBoard(R.sid).catch(() => {}); }
    },
    wipe(){ const B = R.B; B.gone = B.gone || {}; B.s.forEach(s => { B.gone[s.id] = 1; }); B.s = []; B.live = {}; B.mine = []; Board.draw(); Board.over(); },
    async image(f){
      try{
        const u = URL.createObjectURL(f), im = new Image(); await new Promise((ok, no) => { im.onload = ok; im.onerror = no; im.src = u; });
        const k = Math.min(1, 1100 / Math.max(im.width, im.height)), c = document.createElement("canvas"); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
        const W = A().BW, H = A().BH, s = Math.min((W - 160) / c.width, (H - 80) / c.height, 1.4), w = Math.round(c.width * s), h = Math.round(c.height * s), px = Math.round((W - w) / 2), py = Math.round((H - h) / 2);
        if(!R) return; Board.add({ id: uid(), t: "img", by: R.side, at: Date.now(), p: [px, py, px + w, py + h], src: c.toDataURL("image/jpeg", 0.78) }, true);
        if(R.stage !== "board" && R.side === "teacher") UI.setStage("board");
      }catch(e){ UI.note("This picture couldn't be opened. Try a JPG or PNG."); }
    }
  };
  function pickFile(accept, cb){ const i = document.createElement("input"); i.type = "file"; i.accept = accept; i.onchange = () => { if(i.files[0]) cb(i.files[0]); }; i.click(); }

  /* ================================================================== INK
     Drawing over a shared activity or screen. The lines fade after a few seconds, so nothing has to be cleaned. */
  const Ink = {
    init(){
      const c = R.ink = R.$(".rm-ink"); R.inks = []; let cur = null, last = 0;
      const pt = e => { const r = c.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1)]; };
      c.addEventListener("pointerdown", e => { e.preventDefault(); c.setPointerCapture(e.pointerId); cur = { id: uid(), me: 1, p: pt(e), at: Infinity }; R.inks.push(cur); Ink.go(); });
      c.addEventListener("pointermove", e => { if(!cur) return; cur.p.push(...pt(e)); if(performance.now() - last > 33){ last = performance.now(); Net.tell({ t: "ink", id: cur.id, p: cur.p }); } });
      const end = () => { if(!cur) return; cur.at = Date.now(); Net.tell({ t: "ink", id: cur.id, p: cur.p, end: 1 }); cur = null; }; c.addEventListener("pointerup", end); c.addEventListener("pointercancel", end);
      // the pointer: the other person sees where you are pointing
      let lt = 0; R.$(".rm-stage").addEventListener("pointermove", e => { if(R.stage === "talk" || R.stage === "board" && e.pointerType === "touch" || performance.now() - lt < 45) return; const r = Ink.rect(); if(!r) return; const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height; if(x < 0 || y < 0 || x > 1 || y > 1) return; lt = performance.now(); Net.blink({ t: "cu", x, y }); });
    },
    rect(){
      if(R.stage === "act"){ const e = R.side === "teacher" ? R.$(".rm-glass") : R.frameEl; return e && e.getBoundingClientRect(); }
      if(R.stage === "board") return R.B.cv.getBoundingClientRect();
      if(R.stage === "screen"){ const v = R.$(".rm-scr video"), b = v.getBoundingClientRect(); if(!v.videoWidth) return b; const k = Math.min(b.width / v.videoWidth, b.height / v.videoHeight), w = v.videoWidth * k, h = v.videoHeight * k; return new DOMRect(b.left + (b.width - w) / 2, b.top + (b.height - h) / 2, w, h); }
      return null;
    },
    fit(){ if(!R || !R.ink) return; const r = Ink.rect(), s = R.$(".rm-stage").getBoundingClientRect(); if(!r || !r.width) return; const c = R.ink; c.style.cssText = "left:" + (r.left - s.left) + "px;top:" + (r.top - s.top) + "px;width:" + r.width + "px;height:" + r.height + "px"; const d = Math.min(devicePixelRatio || 1, 2); if(c.width !== Math.round(r.width * d)){ c.width = Math.round(r.width * d); } if(c.height !== Math.round(r.height * d)) c.height = Math.round(r.height * d); },
    on(v){ R.inkOn = v; R.box.classList.toggle("ink-on", v); Ink.fit(); UI.paintTop(); },
    go(){ if(R.inkRaf) return; const step = () => { if(!R) return; const c = R.ink, x = c.getContext("2d"), now = Date.now(); x.clearRect(0, 0, c.width, c.height); x.lineCap = x.lineJoin = "round"; x.lineWidth = Math.max(4, c.width / 260);
      R.inks = R.inks.filter(k => now - k.at < 6000); R.inks.forEach(k => { x.globalAlpha = k.at === Infinity ? 1 : clamp((6000 - (now - k.at)) / 1200, 0, 1); x.strokeStyle = (R.side === "teacher") === !!k.me ? "#E74C3C" : "#2E86DE"; x.beginPath(); for(let i = 0; i < k.p.length; i += 2) x[i ? "lineTo" : "moveTo"](k.p[i] * c.width, k.p[i + 1] * c.height); if(k.p.length === 2) x.lineTo(k.p[0] * c.width + 1, k.p[1] * c.height); x.stroke(); }); x.globalAlpha = 1;
      R.inkRaf = R.inks.length ? requestAnimationFrame(step) : 0; }; R.inkRaf = requestAnimationFrame(step); },
    cursor(m){ const r = Ink.rect(), s = R.$(".rm-stage").getBoundingClientRect(), e = R.$(".rm-cursor"); if(!r) return; e.style.transform = "translate(" + (r.left - s.left + m.x * r.width) + "px," + (r.top - s.top + m.y * r.height) + "px)"; e.classList.add("on"); clearTimeout(R.curT); R.curT = setTimeout(() => e.classList.remove("on"), 2500); }
  };

  /* ================================================================== CHAT and files
     Words are also saved in the site's Messages, so they are still there after the lesson. Files are not saved. */
  const MAXF = 25 * 1024 * 1024;
  const Chat = {
    init(){
      const f = R.$(".rm-form"), i = f.querySelector("textarea");
      f.onsubmit = e => { e.preventDefault(); const t = i.value.trim(); if(!t) return; i.value = ""; Chat.say(t.slice(0, 1000)); };
      i.onkeydown = e => { e.stopPropagation(); if(e.key === "Enter" && !e.shiftKey){ e.preventDefault(); f.requestSubmit(); } };
      f.querySelector("[data-file]").onclick = () => pickFile("", Files.send);
      let stop = null, once = false; stop = Store.watchMessages(R.sid, l => { if(once || !R) return; once = true; if(stop) stop(); const old = l.slice(-20).map(m => ({ me: m.from === R.side, text: m.text || (m.ref ? "Question about: " + m.ref.title : ""), old: 1 })); R.msgs = old.concat(R.msgs); Chat.paint(); }); if(once) stop();
    },
    say(text){ R.msgs.push({ me: true, text }); Chat.paint(); Net.tell({ t: "say", text }); Store.sendMessage(R.sid, R.side, text).catch(() => UI.note("The message couldn't be saved. Check your internet connection.")); },
    got(o){ R.msgs.push(o); Chat.paint(); if(!R.chatOpen){ R.unread++; UI.paintBar(); UI.note((o.text ? R.peerName + ": " + o.text : R.peerName + " sent a file: " + o.file.name).slice(0, 140)); } clearTimeout(R.readT); R.readT = setTimeout(() => R && Store.markChatRead(R.sid, R.side), 2500); },
    paint(){
      const b = R.$(".rm-msgs"); if(!b) return;
      b.innerHTML = R.msgs.length ? R.msgs.map((m, i) => '<div class="rm-m' + (m.me ? " me" : "") + (m.old ? " old" : "") + '">' + (m.file ? Files.card(m.file, i) : A().linkify(esc(m.text)).replace(/ data-here="1"/g, ' target="_blank" rel="noopener"').replace(/\n/g, "<br>")) + '</div>').join("") : '<p class="rm-none">Write a message or send a photo of the homework.</p>';
      b.scrollTop = b.scrollHeight;
    }
  };
  const Files = {
    card(f, i){ const pic = f.url && f.pic; return (pic ? '<img src="' + f.url + '" alt="' + esc(f.name) + '">' : "") + '<b>' + esc(f.name) + '</b><small>' + (f.done ? (f.size > 1e6 ? (f.size / 1e6).toFixed(1) + " MB" : Math.ceil(f.size / 1000) + " KB") : (f.me ? "Sending " : "Receiving ") + Math.round(100 * (f.got || 0) / f.size) + "%") + '</small>' +
      (f.done ? '<span class="rm-fa">' + (f.me ? "" : '<a href="' + f.url + '" download="' + esc(f.name) + '">Save</a>') + (pic ? '<button data-toboard="' + i + '">Put on the board</button>' : "") + '</span>' : ""); },
    async send(file){
      const c = R.ch.file; if(!c || c.readyState !== "open") return UI.note("You can send files when you are both in the lesson.");
      if(file.size > MAXF) return UI.note("This file is too big. The limit is 25 MB."); if(!file.size) return;
      const pic = /^image\/(png|jpeg|webp|gif)$/.test(file.type), f = { me: true, name: file.name.slice(0, 120), size: file.size, got: 0, pic, blob: file, url: pic ? URL.createObjectURL(file) : "" };
      R.msgs.push({ me: true, file: f }); Chat.paint();
      R.fileQ = (R.fileQ || Promise.resolve()).then(async () => {
        c.send(JSON.stringify({ name: f.name, size: f.size, type: pic ? file.type : "" }));
        for(let o = 0; o < file.size; o += 16000){ if(!R || c.readyState !== "open") throw 0; while(c.bufferedAmount > 1e6) await new Promise(r => setTimeout(r, 40)); c.send(await file.slice(o, o + 16000).arrayBuffer()); f.got = Math.min(file.size, o + 16000); if(o % 320000 === 0) Chat.paint(); }
        f.done = true; Chat.paint();
      }).catch(() => { if(R) UI.note("The file wasn't sent. Please try again."); });
    },
    onData(d){
      if(typeof d === "string"){ const h = JSON.parse(d); if(!(h.size > 0 && h.size <= MAXF)) { R.fin = null; return; } const pic = /^image\/(png|jpeg|webp|gif)$/.test(h.type); R.fin = { f: { name: String(h.name || "file").slice(0, 120), size: h.size, got: 0, pic }, type: pic ? h.type : "application/octet-stream", parts: [] }; Chat.got({ file: R.fin.f }); return; }
      const x = R.fin; if(!x) return; x.parts.push(d); x.f.got += d.byteLength;
      if(x.f.got >= x.f.size){ x.f.blob = new Blob(x.parts, { type: x.type }); x.f.url = URL.createObjectURL(x.f.blob); x.f.done = true; R.fin = null; Chat.paint(); } else if(x.parts.length % 20 === 0) Chat.paint();
    }
  };

  /* ================================================================== RECORDING (teacher, computer only)
     Records this browser tab plus both voices; the file is saved on the teacher's computer. */
  const Rec = {
    can: () => R.side === "teacher" && canShare() && !!window.MediaRecorder,
    async start(){
      let s; try{ s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 24 }, audio: false, preferCurrentTab: true, selfBrowserSurface: "include" }); }catch(e){ return; }
      if(!R) return s.getTracks().forEach(t => t.stop());
      const ac = new AudioContext(), out = ac.createMediaStreamDestination(), srcs = [], hook = tr => { if(tr) try{ const n = ac.createMediaStreamSource(new MediaStream([tr])); n.connect(out); srcs.push(n); }catch(e){} };
      const wire = () => { srcs.splice(0).forEach(n => n.disconnect()); hook(R.local.mic); if(R.tx){ hook(R.tx.mic.receiver.track); hook(R.tx.sca.receiver.track); } hook(R.local.sca); };
      wire();
      const type = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/webm;codecs=vp9,opus", "video/webm"].find(t => MediaRecorder.isTypeSupported(t)) || "", r = new MediaRecorder(new MediaStream([s.getVideoTracks()[0], out.stream.getAudioTracks()[0]]), { mimeType: type, videoBitsPerSecond: 2500000 }), parts = [];
      r.ondataavailable = e => { if(e.data.size) parts.push(e.data); };
      const name = "Lesson - " + (R.student.name || "student").replace(/[\\/:*?"<>|]+/g, "") + " - " + new Date().toISOString().slice(0, 10) + (/mp4/.test(type) ? ".mp4" : ".webm");
      r.onstop = () => { s.getTracks().forEach(t => t.stop()); ac.close(); const a = document.createElement("a"), u = URL.createObjectURL(new Blob(parts, { type: type.split(";")[0] })); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); A().toast("The recording is saved in your Downloads folder."); };
      s.getVideoTracks()[0].onended = Rec.stop; r.start(4000); R.rec = { r, wire }; Media.tell(); UI.paintTop(); UI.paintBar();
    },
    stop(){ if(!R || !R.rec) return; const x = R.rec.r; R.rec = null; if(x.state !== "inactive") x.stop(); Media.tell(); UI.paintTop(); UI.paintBar(); }
  };

  /* ================================================================== PICKER: what to do together */
  const Pick = {
    async open(){
      const p = R.$(".rm-pick"); R.box.classList.add("pick-on");
      if(!p.firstChild){
        p.innerHTML = '<header><h2>Open for both of you</h2><button data-close aria-label="Close">' + icon("x") + '</button></header><input type="search" placeholder="Search topics and games: fractions, clock, money" aria-label="Search topics and games" autocomplete="off">' +
          '<nav>' + [["hw", "Homework"], ["skill", "Topics"], ["game", "Games"], ["quiz", "Quizzes"]].map(t => '<button data-pt="' + t[0] + '">' + t[1] + '</button>').join("") + '</nav><div class="rm-list"></div>';
        p.querySelector("[data-close]").onclick = Pick.close; p.querySelector("input").oninput = Pick.paint; p.querySelector("input").onkeydown = e => { if(e.key === "Escape") Pick.close(); e.stopPropagation(); };
        p.querySelector("nav").onclick = e => { const b = e.target.closest("[data-pt]"); if(b){ R.pt = b.dataset.pt; p.querySelector("input").value = ""; Pick.paint(); } };
        p.querySelector(".rm-list").addEventListener("click", e => { const b = e.target.closest("[data-a]"); if(b){ Pick.close(); UI.openAct(R.items[+b.dataset.a]); } });
        p.querySelector(".rm-list").addEventListener("change", e => { if(e.target.matches("select")){ R.pg = e.target.value; Pick.paint(); } });
      }
      if(!R.pdata){
        p.querySelector(".rm-list").innerHTML = '<p class="rm-none">Loading…</p>';
        const [asg, topics, quizzes] = await Promise.all([Store.listAssignments(), Store.listTopics(), Store.listQuizzes()].map(x => x.catch(() => []))); if(!R) return;
        const st = R.student; R.pdata = { asg: asg.filter(a => A().itemFor(a, st)).map(a => a.skills ? A().asgFor(a, st.id) : a).filter(Boolean), topics: topics.filter(t => t.questions && t.questions.length), quizzes: quizzes.filter(q => A().quizFor(q, st.id) && !q.antiCheat) };
        R.pt = R.pdata.asg.length ? "hw" : "skill";
      }
      Pick.paint(); if(!PHONE()) p.querySelector("input").focus();
    },
    close(){ R.box.classList.remove("pick-on"); },
    skill(k){ const i = A().skillInfo(k, R.pdata.topics); return i ? { kind: "skill", key: k, title: i.title, sub: i.sub } : null; },
    game(g, brain, level){ const L = (brain ? TMGames : TMPlay).levels(g.id), ks = Object.keys(L); return { kind: brain ? "brain" : "play", id: g.id, level: level && L[level] ? level : ks[0], title: g.name, sub: g.desc, levels: L }; },
    paint(){
      const p = R.$(".rm-pick"), q = p.querySelector("input").value.trim().toLowerCase().replace(/\b([2-9])(?=[- ]?digit)/g, n => ["two", "three", "four", "five", "six", "seven", "eight", "nine"][n - 2]).replace(/ digit/g, "-digit"), words = q.split(/\s+/).filter(Boolean), out = []; let h = "";
      R.items = []; const row = a => { if(!a) return ""; R.items.push(a); return '<button class="rm-row" data-a="' + (R.items.length - 1) + '">' + (a.kind === "play" || a.kind === "brain" ? A().gameIcon(a.id, a.kind === "brain") : '<span class="rm-ri">' + icon(a.kind === "quiz" ? "text" : "pen") + '</span>') + '<span><b>' + esc(a.title) + '</b><small>' + esc(a.sub || "") + '</small></span></button>'; };
      const sec = (t, rows) => rows ? '<h3>' + esc(t) + '</h3>' + rows : "", D = R.pdata, fits = t => { t = t.toLowerCase().replace(/\b([2-9])(?=-digit)/g, n => ["two", "three", "four", "five", "six", "seven", "eight", "nine"][n - 2]); return words.every(w => t.includes(w) || (w.length > 3 && t.includes(w.replace(/s$/, "")))); };
      p.querySelectorAll("[data-pt]").forEach(b => b.classList.toggle("on", !q && b.dataset.pt === R.pt));
      const games = [].concat(TMPlay.GAMES.map(g => [g, false]), TMGames.GAMES.map(g => [g, true]));
      if(q){
        h += sec("Games", games.filter(([g]) => fits(g.name + " " + g.desc + " " + (g.covers || ""))).slice(0, 12).map(([g, b]) => row(Pick.game(g, b))).join(""));
        h += sec("My practice sets", D.topics.filter(t => fits(t.title)).map(t => row(Pick.skill("c:" + t.id))).join(""));
        const G = TM.CURRICULUM, mine = Math.max(0, G.findIndex(g => g.id === String(R.student.grade)));   // the student's own grade first, then the nearest ones
        G.map((g, i) => [Math.abs(i - mine), g]).sort((x, y) => x[0] - y[0]).forEach(([, gr]) => gr.cats.forEach(c => c.skills.forEach(s => { if(s.g && out.length < 60 && fits(s.t + " " + c.name + " " + gr.name)) out.push(s.id); }))); h += sec("Topics", out.map(k => row(Pick.skill(k))).join(""));
        if(!h) h = '<p class="rm-none">Nothing found. Try a shorter word, like "fraction".</p>';
      } else if(R.pt === "hw"){
        const seen = {}; D.asg.forEach(a => { (a.skills || []).forEach(k => { if(!seen[k]){ seen[k] = 1; h += row(Pick.skill(k)); } }); (a.games || []).forEach(x => { const g = TMPlay.game(x.id), k = x.id + x.level; if(g && !seen[k]){ seen[k] = 1; h += row(Pick.game(g, false, x.level)); } }); });
        if(!h) h = '<p class="rm-none">' + esc(R.student.name) + ' has no homework yet. Open the Topics or Games list.</p>';
      } else if(R.pt === "skill"){
        const g = TM.gradeById(R.pg || R.student.grade) || TM.CURRICULUM[0]; h += '<label class="rm-gr">Grade <select>' + TM.CURRICULUM.map(x => '<option value="' + esc(x.id) + '"' + (x === g ? " selected" : "") + '>' + esc(x.name) + '</option>').join("") + '</select></label>';
        h += sec("My practice sets", D.topics.filter(t => t.grade === g.id).map(t => row(Pick.skill("c:" + t.id))).join("")); g.cats.forEach(c => { h += sec(c.name, c.skills.filter(s => s.g).map(s => row(Pick.skill(s.id))).join("")); });
      } else if(R.pt === "game"){
        [["Math games", g => !g.brain && g.sec !== "ela"], ["Reading and ELA", g => g.sec === "ela"], ["Memory and attention", g => g.brain && (!g.sec || g.sec === "brain")], ["Abacus and mental math", g => g.sec === "mental"], ["Logic puzzles", g => g.sec === "logic"], ["Speed reading", g => g.sec === "reading"]].forEach(([t, f]) => { h += sec(t, TMPlay.GAMES.filter(f).map(g => row(Pick.game(g, false))).join("")); });
        h += sec("Brain games", TMGames.GAMES.map(g => row(Pick.game(g, true))).join(""));
      } else h = D.quizzes.map(x => row({ kind: "quiz", id: x.id, title: x.title || "Quiz", sub: (x.questions || []).length + " questions" + (x.timeLimit ? ", " + x.timeLimit + " min" : "") })).join("") || '<p class="rm-none">No quizzes for ' + esc(R.student.name) + ' yet.</p>';
      p.querySelector(".rm-list").innerHTML = h; p.querySelector(".rm-list").scrollTop = 0;
    }
  };

  /* ================================================================== messages from the other side */
  const CHEERS = ["👍", "👏", "❤️", "🎉", "⭐", "😮"];
  const ON = {
    st(m){ const was = R.peer; R.peer = m; if(m.name) R.peerName = String(m.name).slice(0, 60); if(m.hand && !(was && was.hand)){ ding([660, 880]); UI.note("✋ " + R.peerName + " raised a hand."); } if(m.rec && !(was && was.rec)) UI.note("Your teacher is recording this lesson.");
      if(m.scr && !(was && was.scr)){ R.scrFrom = "peer"; if(R.local.scr) Media.unshare(); UI.setStage("screen", true); } if(!m.scr && was && was.scr && R.stage === "screen" && R.scrFrom === "peer") UI.setStage("talk", R.side === "student"); UI.paintPeer(); UI.paintTop(); UI.paintLink(); },
    stage(m){ if(R.side !== "student") return; if(m.act){ const same = R.act && JSON.stringify(R.act) === JSON.stringify(m.act) && R.mirror && !m.again; UI.setStage("act", true); if(!same) Frame.open(m.act); else R.mirror.snapshot(); Frame.lock(m.lock); } else { if(R.act) Frame.close(); if(m.s === "screen" && !(R.peer && R.peer.scr) && !R.local.scr) m.s = "talk"; if(m.s !== "screen" && R.local.scr) Media.unshare(); UI.setStage(m.s, true); } },
    lock(m){ if(R.side === "student") Frame.lock(m.on); },
    snap(){ if(R.mirror) R.mirror.snapshot(); },
    actok(){ R.box.classList.remove("act-wait"); }, actbad(){ R.box.classList.remove("act-wait"); UI.note("The activity couldn't open on the student's device. Try again or pick another one."); },
    ms: m => Copy.snap(m), md: m => Copy.diff(m), sz: m => R.copyReady && Copy.size(m.sz), sc: m => R.copyReady && Copy.scroll(m),
    cv(m){ const c = R.copyN && R.copyN.get(m.i); if(!c || !c.getContext) return; const im = new Image(); im.onload = () => { if(c.width !== m.w) c.width = m.w; if(c.height !== m.h) c.height = m.h; const x = c.getContext("2d"); x.clearRect(0, 0, m.w, m.h); x.drawImage(im, 0, 0, m.w, m.h); }; if(/^data:image\//.test(m.u)) im.src = m.u; },
    an(m){ const n = R.copyN && R.copyN.get(m.i); if(n && n.animate) n.animate(m.k, m.o); },
    ptr: m => R.side === "student" && R.remoteIn && R.act && R.remoteIn.ptr(m), key: m => R.side === "student" && R.remoteIn && R.act && R.remoteIn.key(m), whl: m => R.side === "student" && R.remoteIn && R.act && R.remoteIn.wheel(m),
    b0(m){ R.B.live[m.s.id] = m.s; Board.over(); }, "b+"(m){ const s = R.B.live[m.id]; if(s){ s.p.push(...m.p); Board.over(); } }, "b="(m){ const s = R.B.live[m.id]; if(s){ s.p = m.p; Board.over(); } },
    b1(m){ Board.add(m.s); }, bx(m){ Board.del(m.id); }, bc(){ if(R.side === "student") Board.wipe(); }, bg(m){ Board.paper(m.bg); },
    ink(m){ let k = R.inks.find(x => x.id === m.id); if(!k){ k = { id: m.id, p: [], at: Infinity }; R.inks.push(k); } k.p = m.p; if(m.end) k.at = Date.now(); Ink.fit(); Ink.go(); },
    cu: m => Ink.cursor(m), say: m => Chat.got({ text: String(m.text || "").slice(0, 2000) }), cheer: m => UI.fly(CHEERS[m.i]),
    ask(m){ if(R.side !== "student") return; if(m.k === "mute"){ Media.setMic(false); UI.note("Your teacher turned off your microphone. You can turn it on again."); } else UI.askOn(m.k); },
    end(){ if(R.side === "student") UI.finish("The lesson is over. Great work today!"); }
  };

  /* ================================================================== UI */
  const UI = {
    /* ---- before joining: check the camera and microphone ---- */
    lobby(){
      R.box.className = "rm rm-lobby";
      R.box.innerHTML = '<div class="rm-lob"><div class="rm-lv"><video autoplay playsinline muted></video><span class="rm-off">' + icon("face") + '</span><div class="rm-lb"><button data-l="mic"></button><button data-l="cam"></button></div></div>' +
        '<div class="rm-lt"><img src="/img/cert/pi-astro.webp" alt=""><h1>' + (R.side === "teacher" ? "Lesson with " + esc(R.student.name) : "Hi, " + esc(String(R.student.name || "").split(/\s+/)[0]) + "! Ready for your lesson?") + '</h1><p class="rm-who"></p>' +
        '<label>Microphone<select data-d="mic"></select></label><div class="rm-meter" aria-hidden="true"><i></i></div><label>Camera<select data-d="cam"></select></label><p class="rm-err" role="alert"></p>' +
        '<div class="rm-go"><button class="rm-join">' + (R.side === "teacher" ? "Start the lesson" : "Join the lesson") + '</button><button class="rm-back">Not now</button></div></div></div>';
      const v = R.$("video"), paint = () => {
        if(!R || R.joined) return; v.srcObject = R.camOn && R.local.cam ? new MediaStream([R.local.cam]) : null; R.$(".rm-lv").classList.toggle("no", !(R.camOn && R.local.cam));
        [["mic", R.micOn && R.local.mic], ["cam", R.camOn && R.local.cam]].forEach(([k, on]) => { const b = R.$('[data-l="' + k + '"]'); b.className = on ? "" : "off"; b.innerHTML = icon(on ? k : k + "Off"); b.setAttribute("aria-label", (k === "mic" ? "Microphone " : "Camera ") + (on ? "on" : "off")); });
        R.$(".rm-err").textContent = [R.err.mic, R.err.cam].filter(Boolean).join(" ");
      };
      const lists = async () => { await UI.devices(R.box); };
      R.repaint = paint; paint();
      R.box.addEventListener("click", async e => {
        const b = e.target.closest("button"); if(!b || R.joined) return;
        if(b.dataset.l === "mic") await Media.setMic(!(R.micOn && R.local.mic)); else if(b.dataset.l === "cam") await Media.setCam(!(R.camOn && R.local.cam));
        else if(b.classList.contains("rm-back")) return UI.leave();
        else if(b.classList.contains("rm-join")){ b.disabled = true; b.textContent = "Connecting…"; try{ await Net.join(); UI.room(); }catch(err){ if(!R) return; R.joined = false; b.disabled = false; b.textContent = "Try again"; R.$(".rm-err").textContent = err.message || "The lesson room couldn't open."; } return; }
        if(R){ paint(); lists(); }
      });
      R.box.addEventListener("change", e => { if(R.joined) return; const k = e.target.dataset && e.target.dataset.d; if(k) UI.pickDevice(k, e.target.value).then(paint); });
      (async () => { await Media.get("mic"); if(!R) return; R.micOn = !!R.local.mic; paint(); await Media.get("cam"); if(!R) return; R.camOn = !!R.local.cam; paint(); lists(); })();
      const who = async () => { if(!R || R.joined) return; try{ const l = (await Net.call("status")).live; if(R && !R.joined) R.$(".rm-who").textContent = l ? R.peerName + " is already in the room." : R.side === "teacher" ? R.peerName + " will see that the lesson has started." : "Your teacher isn't here yet. You can join and wait."; }catch(e){} setTimeout(who, 5000); }; who();
      const m = () => { if(!R || R.joined) return; const i = R.$(".rm-meter i"); if(i) i.style.transform = "scaleX(" + (R.micOn ? clamp(Media.level() * 2.2, 0, 1) : 0) + ")"; requestAnimationFrame(m); }; m();
    },
    async devices(root){
      const l = await navigator.mediaDevices.enumerateDevices().catch(() => []); if(!R) return;
      root.querySelectorAll("select[data-d]").forEach(s => { const k = s.dataset.d, t = { mic: "audioinput", cam: "videoinput", spk: "audiooutput" }[k], list = l.filter(d => d.kind === t && d.deviceId), cur = k === "spk" ? store.get("spk") : R.local[k] && R.local[k].getSettings().deviceId;
        s.innerHTML = list.length ? list.map((d, i) => '<option value="' + esc(d.deviceId) + '"' + (d.deviceId === cur ? " selected" : "") + '>' + esc(d.label || "Device " + (i + 1)) + '</option>').join("") : '<option value="">Not found</option>'; s.disabled = !list.length; });
    },
    async pickDevice(k, id){ store.set(k, id); if(k === "spk"){ R.box.querySelectorAll("audio").forEach(a => a.setSinkId && a.setSinkId(id).catch(() => {})); return; } if(await Media.get(k)){ if(k === "mic") R.local.mic.enabled = R.micOn; if(R.joined) Media.changed(); } else UI.note(R.err[k]); if(R && R.rec) R.rec.wire(); },

    /* ---- the room itself ---- */
    room(){
      const T = R.side === "teacher", b = (k, ic, t, cls) => '<button data-r="' + k + '" class="' + (cls || "") + '"><span class="rm-ic">' + icon(ic) + '</span><small>' + t + '</small></button>';
      R.box.className = "rm rm-in s-talk " + R.side; R.repaint = null; R.t0 = Date.now();
      R.box.innerHTML = '<header class="rm-top"><img src="/img/pi.webp" alt=""><b class="rm-title">' + (T ? "Lesson with " + esc(R.student.name) : "Your lesson") + '</b><span class="rm-time">00:00</span><span class="rm-recb" hidden>Recording</span><span class="rm-acts"></span><button class="rm-net" data-r="net"><i></i><i></i><i></i><span></span></button></header>' +
        '<div class="rm-main"><section class="rm-stage"><div class="rm-talk"><video autoplay playsinline></video><div class="rm-wait"></div></div><div class="rm-scr"><video autoplay playsinline muted></video><p class="rm-mine">You are sharing your screen.</p></div><div class="rm-board"></div><div class="rm-act"></div><div class="rm-actw"><img src="/img/cert/pi-rocket.webp" alt=""><b>Opening…</b></div><div class="rm-lockm"><b>Look here! Your teacher is showing something.</b></div><canvas class="rm-ink"></canvas><div class="rm-cursor"><svg viewBox="0 0 24 24"><path d="M4 3l16 8-7 2-3 7z"/></svg><span></span></div><div class="rm-fly" aria-hidden="true"></div></section>' +
        '<aside class="rm-side"><div class="rm-tile rm-tp"><video autoplay playsinline muted></video><span class="rm-off">' + icon("face") + '</span><em></em></div><div class="rm-tile rm-tm"><video autoplay playsinline muted></video><span class="rm-off">' + icon("face") + '</span><em></em></div>' +
        '<div class="rm-chat"><header><b>Chat</b><button data-r="chat" aria-label="Close chat">' + icon("x") + '</button></header><div class="rm-msgs"></div><form class="rm-form"><button type="button" data-file title="Send a photo or file" aria-label="Send a photo or file">' + icon("clip") + '</button><textarea rows="1" maxlength="1000" placeholder="Message" aria-label="Message"></textarea><button aria-label="Send">' + icon("send") + '</button></form></div></aside></div>' +
        '<aside class="rm-pick"></aside><div class="rm-pop"></div><div class="rm-notes" role="status"></div>' +
        '<footer class="rm-bar">' + b("mic", "mic", "Mute") + b("cam", "cam", "Camera") + (canShare() ? b("share", "screen", "Share") : "") + (T ? b("board", "board", "Board") + b("pick", "game", "Topics and games", "main") : "") + b("chat", "chat", "Chat") + b("cheer", "smile", "React") + (T ? "" : b("hand", "hand", "Raise hand")) + b("more", "more", "More") + b("leave", "leave", T ? "End" : "Leave", "bad") + '</footer><audio class="rm-a1" autoplay></audio><audio class="rm-a2" autoplay></audio>';
      R.box.addEventListener("click", UI.click);
      R.msgs = []; R.unread = 0; Board.init(); Ink.init(); Chat.init(); Chat.paint();
      UI.paintMe(); UI.paintPeer(); UI.paintBar(); UI.paintTop(); UI.paintLink(); if(R.tx) UI.bindRemote();
      R.tick = setInterval(() => { const e = R.$(".rm-time"); if(e) e.textContent = clock(Math.floor((Date.now() - R.t0) / 1000)); }, 1000);
      R.ro = new ResizeObserver(() => { if(R){ Copy.fit(); Ink.fit(); } }); R.ro.observe(R.$(".rm-stage")); R.$(".rm-scr video").onresize = () => R && Ink.fit();
      if(R.side === "student") setTimeout(() => R && Frame.load().catch(() => {}), 2500);   // get the activities ready before they are needed
      if(navigator.wakeLock){ const lock = () => navigator.wakeLock.request("screen").then(w => { if(R) R.wake = w; else w.release(); }, () => {}); lock(); R.onVis = () => { if(!document.hidden && R) lock(); }; document.addEventListener("visibilitychange", R.onVis); }
      window.addEventListener("beforeunload", R.onUnload = e => { if(R && R.up){ e.preventDefault(); e.returnValue = ""; } });
      window.addEventListener("pagehide", R.onHide = () => { if(R) try{ fetch("/api/room/leave", { method: "POST", keepalive: true, headers: { "content-type": "application/json", authorization: "Bearer " + CF.token() }, body: JSON.stringify({ room: R.sid, cid: R.cid }) }); }catch(e){} });
    },
    click(e){
      const tb = e.target.closest("[data-toboard]"); if(tb){ const f = R.msgs[+tb.dataset.toboard].file; Board.image(f.blob); if(R.side === "student") UI.note("The picture is on the board."); return; }
      const b = e.target.closest("[data-r]"); if(!b){ if(!e.target.closest(".rm-pop")) UI.pop(null); return; }
      const k = b.dataset.r, T = R.side === "teacher";
      if(k !== "more" && k !== "cheer" && k !== "leave" && k !== "net") UI.pop(null);
      if(k === "mic") Media.setMic(!R.micOn); else if(k === "cam") Media.setCam(!R.camOn); else if(k === "share") Media.share();
      else if(k === "board") UI.setStage(R.stage === "board" ? "talk" : "board"); else if(k === "pick") R.box.classList.contains("pick-on") ? Pick.close() : Pick.open();
      else if(k === "chat"){ R.chatOpen = !R.chatOpen; R.box.classList.toggle("chat-on", R.chatOpen); R.unread = 0; UI.paintBar(); if(R.chatOpen){ R.$(".rm-notes").textContent = ""; Chat.paint(); if(!PHONE()) R.$(".rm-form textarea").focus(); } }
      else if(k === "hand"){ R.hand = !R.hand; Media.tell(); UI.paintBar(); }
      else if(k === "cheer") UI.pop("cheer", b, CHEERS.map((c, i) => '<button data-r="cheer1" data-i="' + i + '">' + c + '</button>').join(""));
      else if(k === "cheer1"){ UI.fly(CHEERS[+b.dataset.i]); Net.tell({ t: "cheer", i: +b.dataset.i }); UI.pop(null); }
      else if(k === "more") UI.more(b);
      else if(k === "full"){ document.fullscreenElement ? document.exitFullscreen() : R.box.requestFullscreen && R.box.requestFullscreen().catch(() => {}); UI.pop(null); }
      else if(k === "rec"){ UI.pop(null); R.rec ? Rec.stop() : Rec.start(); }
      else if(k === "low"){ store.set("low", store.get("low") === "1" ? "0" : "1"); Net.quality(); UI.more(null); }
      else if(k === "askmic"){ Net.tell({ t: "ask", k: R.peer && R.peer.mic ? "mute" : "mic" }); UI.pop(null); } else if(k === "askcam"){ Net.tell({ t: "ask", k: "cam" }); UI.pop(null); }
      else if(k === "yes"){ UI.pop(null); b.dataset.k === "mic" ? Media.setMic(true) : Media.setCam(true); } else if(k === "no") UI.pop(null);
      else if(k === "net") UI.netInfo(b);
      else if(k === "leave") UI.pop("leave", b, T ? '<p>Finish the lesson with ' + esc(R.student.name) + '?</p><button data-r="end" class="bad">End the lesson for both</button><button data-r="out">Only I leave</button>' : '<p>Leave the lesson?</p><button data-r="out" class="bad">Leave</button><button data-r="no">Stay</button>');
      else if(k === "end"){ Net.tell({ t: "end" }); setTimeout(() => UI.leave(), 150); } else if(k === "out") UI.leave();
      else if(k === "ink") Ink.on(!R.inkOn); else if(k === "close") UI.setStage("talk"); else if(k === "again") UI.openAct(R.act);
      else if(k === "lock"){ R.lock = !R.lock; Net.tell({ t: "lock", on: R.lock }); UI.paintTop(); }
      else if(k === "vid") UI.openAct(Object.assign({}, R.act, { video: 1 }));
    },
    /* what fills the big area. The teacher decides; the student's screen follows. */
    setStage(s, follow){
      if(!R || !R.$(".rm-stage")) return; const was = R.stage; R.stage = s;
      ["talk", "board", "act", "screen"].forEach(x => R.box.classList.toggle("s-" + x, x === s));
      if(R.inkOn && s !== was) Ink.on(false); R.inks.length = 0; Pick.close(); R.$(".rm-cursor").classList.remove("on");
      if(s === "screen"){ const v = R.$(".rm-scr video"), mine = R.scrFrom === "me"; v.srcObject = mine ? null : R.remote.scr || null; R.$(".rm-scr").classList.toggle("mine", mine); if(!mine) v.play().catch(() => {}); }
      if(s !== "screen" && R.local.scr) Media.unshare();
      if(s !== "act"){ R.box.classList.remove("act-wait", "act-live"); if(R.side === "teacher"){ R.act = null; R.lock = false; } else if(R.act) Frame.close(); }
      if(R.side === "teacher" && !follow || (R.side === "teacher" && s === "talk")) UI.tellStage();
      Net.quality(); UI.paintTop(); UI.paintBar(); requestAnimationFrame(() => { if(R){ Copy.fit(); Ink.fit(); } });
    },
    tellStage(again){ if(R.side === "teacher") Net.tell({ t: "stage", s: R.stage, act: R.stage === "act" ? R.act : null, lock: R.lock, again }); },
    async openAct(a){
      if(!a) return; if(!R.up) return UI.note("The activity will open when " + R.student.name + " joins the lesson.");
      R.lock = false; UI.setStage("act", true); R.act = a; R.box.classList.add("act-wait"); R.box.classList.remove("act-live"); UI.paintTop();
      if(!R.copyF) await Copy.build(); if(R && R.act === a) UI.tellStage(1);
    },

    /* ---- connection events ---- */
    onUp(){ R.lostAt = 0; R.restarted = 0; UI.paintLink(); Media.tell(); if(!R.met){ R.met = true; R.t0 = Date.now(); } ding([523, 784]); Net.quality(); if(R.side === "teacher" && R.stage !== "talk") UI.tellStage(R.stage === "act" ? 1 : 0); UI.pushBoard(); },
    pushBoard(){ if(R.side === "teacher" && R.B && R.B.s.length && R.B.s.length < 400) R.B.s.filter(s => s.at > R.t0 - 1000 && s.t !== "img").forEach(s => Net.tell({ t: "b1", s })); },
    onDown(){ R.peer = null; if(R.side === "student" && R.mirror){ R.mirror.stop(); R.mirror = null; } UI.paintPeer(); UI.paintLink(); },
    onGone(){ if(R.stage === "screen" && R.scrFrom === "peer") UI.setStage("talk", true); if(R.side === "student" && R.stage !== "screen") UI.setStage("talk", true); UI.note(R.peerName + " left the lesson."); UI.paintLink(); },
    bindRemote(){ if(!R.$(".rm-talk")) return; const put = (q, s) => { const e = R.$(q); if(e.srcObject !== s){ e.srcObject = s; e.play().catch(() => {}); } }; put(".rm-talk video", R.remote.cam); put(".rm-tp video", R.remote.cam); put(".rm-a1", R.remote.snd); put(".rm-a2", R.remote.sca); const k = store.get("spk"); if(k) R.box.querySelectorAll("audio").forEach(a => a.setSinkId && a.setSinkId(k).catch(() => {})); if(R.rec) R.rec.wire(); if(R.stage === "screen" && R.scrFrom === "peer") put(".rm-scr video", R.remote.scr); },

    /* ---- painting ---- */
    paintLink(){
      if(!R || !R.$(".rm-net")) return; const n = R.$(".rm-net"), w = R.$(".rm-wait"), ok = R.up && !R.lostAt, N = R.net || {};
      n.dataset.l = ok ? N.level || 2 : 0; n.querySelector("span").textContent = ok ? (N.rtt != null ? N.rtt + " ms" : "Connected") : R.pollFail > 2 ? "No internet" : R.other || R.pc ? "Connecting" : "Waiting";
      R.box.classList.toggle("is-up", !!ok);
      w.innerHTML = ok ? (R.peer && !R.peer.cam ? '<span class="rm-big">' + icon("face") + '</span><b>' + esc(R.peerName) + '</b><p>The camera is off.</p>' : "")
        : '<img src="/img/cert/pi-planet.webp" alt=""><b>' + (R.pollFail > 2 ? "Your internet connection is lost" : R.lostAt ? "Reconnecting…" : R.other || R.pc ? "Connecting to " + esc(R.peerName) + "…" : R.side === "teacher" ? "Waiting for " + esc(R.student.name) : "Your teacher will be here soon") + '</b><p>' +
          (R.tries >= 2 ? "This is taking long. One of the networks may be blocking video calls. Try another Wi-Fi or mobile internet." : R.pollFail > 2 ? "The lesson will continue by itself when it is back." : R.other || R.pc ? "This takes a few seconds." : R.side === "teacher" ? "A \"Join the lesson\" button is on their page now." : "Stay here. The lesson will start by itself.") + '</p>';
    },
    paintMe(){ if(R.repaint) return R.repaint(); const t = R.$(".rm-tm"); if(!t) return; const on = R.camOn && R.local.cam, v = t.querySelector("video"); if(on){ if(!v.srcObject || v.srcObject.getTracks()[0] !== R.local.cam) v.srcObject = new MediaStream([R.local.cam]); } else v.srcObject = null; t.classList.toggle("no", !on); t.querySelector("em").innerHTML = "You" + (R.micOn ? "" : icon("micOff")); },
    paintPeer(){ const t = R.$(".rm-tp"); if(!t) return; const p = R.peer || {}; t.classList.toggle("no", !p.cam); t.querySelector("em").innerHTML = (p.hand ? "✋ " : "") + esc(R.peerName) + (R.peer && !p.mic ? icon("micOff") : ""); R.$(".rm-cursor span").textContent = R.peerName.split(/\s+/)[0]; },
    paintBar(){
      const set = (k, on, ic, txt, cls) => { const b = R.$('.rm-bar [data-r="' + k + '"]'); if(!b) return; b.classList.toggle(cls || "on", !!on); if(ic) b.querySelector(".rm-ic").innerHTML = icon(ic); if(txt) b.querySelector("small").textContent = txt; b.setAttribute("aria-pressed", !!on); };
      set("mic", !R.micOn, R.micOn ? "mic" : "micOff", R.micOn ? "Mute" : "Unmute", "off"); set("cam", !R.camOn, R.camOn ? "cam" : "camOff", R.camOn ? "Camera" : "Turn on", "off");
      set("share", R.local.scr, null, R.local.scr ? "Stop sharing" : "Share"); set("board", R.stage === "board"); set("pick", R.stage === "act"); set("chat", R.chatOpen); set("hand", R.hand, null, R.hand ? "Lower hand" : "Raise hand");
      const c = R.$('.rm-bar [data-r="chat"]'); if(c) c.dataset.n = R.unread || "";
    },
    paintTop(){
      const a = R.$(".rm-acts"), T = R.side === "teacher"; if(!a) return; const b = (k, ic, t, on) => '<button data-r="' + k + '" class="' + (on ? "on" : "") + '" title="' + t + '">' + icon(ic) + '<span>' + t + '</span></button>'; let h = "";
      if(R.stage === "act" && R.act && T){ h = '<b>' + esc(R.act.title) + '</b>'; if(R.act.levels && Object.keys(R.act.levels).length > 1) h += '<select class="rm-lv2" aria-label="Level">' + Object.keys(R.act.levels).map(k => '<option value="' + esc(k) + '"' + (k === R.act.level ? " selected" : "") + '>' + esc(R.act.levels[k]) + '</option>').join("") + '</select>'; if(R.act.kind === "skill" && A().hasVideo(R.act.key)) h += b("vid", "play", "Video"); h += b("lock", R.lock ? "play" : "pause", R.lock ? "Let the student work" : "Pause the student", R.lock) + b("ink", "pen", "Draw", R.inkOn) + b("pick", "swap", "Change") + b("close", "x", "Close"); }
      else if(R.stage === "act" && R.act) h = '<b>' + esc(R.act.title) + '</b>' + b("ink", "pen", "Draw", R.inkOn);
      else if(R.stage === "screen" && R.scrFrom === "peer") h = '<b>' + esc(R.peerName) + ' is sharing</b>' + b("ink", "pen", "Draw", R.inkOn);
      else if(R.stage === "board") h = '<b>Lesson board</b>' + (T ? b("close", "x", "Close") : "");
      a.innerHTML = h; const s = a.querySelector("select"); if(s) s.onchange = () => UI.openAct(Object.assign({}, R.act, { level: s.value }));
      const r = R.$(".rm-recb"); r.hidden = !(R.rec || (R.peer && R.peer.rec)); R.box.classList.toggle("has-acts", !!h);
    },
    note(t){ if(!R || !t) return; const b = R.$(".rm-notes"); if(!b) return void (R.$(".rm-err") && (R.$(".rm-err").textContent = t)); const d = document.createElement("div"); d.textContent = t; b.appendChild(d); while(b.children.length > 3) b.firstChild.remove(); setTimeout(() => d.remove(), 5500); },
    fly(c){ if(!c) return; const b = R.$(".rm-fly"); for(let i = 0; i < 7; i++){ const s = document.createElement("span"); s.textContent = c; s.style.cssText = "left:" + (12 + Math.random() * 76) + "%;animation-delay:" + i * 0.09 + "s;font-size:" + (34 + Math.random() * 30) + "px"; b.appendChild(s); setTimeout(() => s.remove(), 3200); } },
    pop(k, at, html){ const p = R.$(".rm-pop"); if(!p) return; if(!k || (R.popK === k && at)){ p.classList.remove("on"); R.popK = null; return; } R.popK = k; p.className = "rm-pop on p-" + k; p.innerHTML = html; if(at){ const r = at.getBoundingClientRect(), w = p.offsetWidth; p.style.left = clamp(r.left + r.width / 2 - w / 2, 8, innerWidth - w - 8) + "px"; if(r.top > innerHeight / 2){ p.style.bottom = innerHeight - r.top + 8 + "px"; p.style.top = ""; } else { p.style.top = r.bottom + 8 + "px"; p.style.bottom = ""; } } },
    more(at){
      const T = R.side === "teacher", low = store.get("low") === "1", spk = "setSinkId" in HTMLMediaElement.prototype; if(!at) R.popK = null; const p = R.$(".rm-pop");
      const h = (Rec.can() ? '<button data-r="rec">' + icon("rec") + (R.rec ? "Stop recording" : "Record the lesson") + '</button>' : "") + (R.box.requestFullscreen ? '<button data-r="full">' + icon("full") + 'Full screen</button>' : "") +
        (T && R.peer ? '<button data-r="askmic">' + icon(R.peer.mic ? "micOff" : "mic") + (R.peer.mic ? "Mute the student" : "Ask to unmute") + '</button>' + (R.peer.cam ? "" : '<button data-r="askcam">' + icon("cam") + 'Ask to turn on the camera</button>') : "") +
        '<button data-r="low" aria-pressed="' + low + '">' + icon("gear") + (low ? "Slow internet mode is on" : "Slow internet mode") + '</button><label>Microphone<select data-d="mic"></select></label><label>Camera<select data-d="cam"></select></label>' + (spk ? '<label>Speaker<select data-d="spk"></select></label>' : "");
      if(at) UI.pop("more", at, h); else { p.innerHTML = h; R.popK = "more"; } p.onchange = e => { if(e.target.dataset.d) UI.pickDevice(e.target.dataset.d, e.target.value); }; UI.devices(p);
    },
    netInfo(at){ const n = R.net || {}; UI.pop("net", at, R.up && !R.lostAt ? '<p><b>' + (n.level === 3 ? "Good connection" : n.level === 1 ? "Weak connection" : "Fair connection") + '</b></p><p>Delay (ping): ' + (n.rtt == null ? "measuring" : n.rtt + " ms") + '<br>Lost data: ' + (100 * (n.loss || 0)).toFixed(1) + '%<br>Path: ' + (n.relay ? "through a relay server" : "direct, device to device") + '</p>' : '<p>' + (R.side === "teacher" ? "The student is not connected." : "Your teacher is not connected.") + '</p>'); },
    askOn(k){ UI.pop("ask", R.$('.rm-bar [data-r="' + k + '"]'), '<p>Your teacher asks you to turn on your ' + (k === "mic" ? "microphone" : "camera") + '.</p><button data-r="yes" data-k="' + (k === "mic" ? "mic" : "cam") + '" class="good">Turn it on</button><button data-r="no">Not now</button>'); ding([660, 880]); },
    replaced(){ UI.finish("This lesson is open in another window."); },
    finish(text){ const w = R.t0 && R.met ? Math.round((Date.now() - R.t0) / 60000) : 0; const res = R.done; UI.close(); const d = document.createElement("div"); d.className = "rm rm-lobby rm-bye"; d.innerHTML = '<div class="rm-end"><img src="/img/cert/pi-party.webp" alt=""><h1></h1>' + (w ? '<p>' + w + ' minute' + (w === 1 ? "" : "s") + ' together.</p>' : "") + '<button class="rm-join">Back to my page</button></div>'; d.querySelector("h1").textContent = text; document.body.appendChild(d); d.querySelector("button").onclick = () => { d.remove(); res(); }; d.querySelector("button").focus(); },
    leave(){ const d = R.done; if(R.rec) Rec.stop(); if(R.joined) Net.call("leave").catch(() => {}); UI.close(); d(); },
    close(){
      if(!R) return; if(R.rec) Rec.stop(); R.joined = false; clearTimeout(R.pollT); clearInterval(R.statT); clearInterval(R.tick); clearTimeout(R.readT); if(R.mirror) R.mirror.stop(); const r = R;
      Media.stop(); R.up = false; Net.drop(); if(R.ro) R.ro.disconnect(); if(R.wake) R.wake.release().catch(() => {}); document.removeEventListener("visibilitychange", R.onVis); window.removeEventListener("beforeunload", R.onUnload); window.removeEventListener("pagehide", R.onHide);
      if(document.fullscreenElement) document.exitFullscreen().catch(() => {}); r.box.remove(); document.documentElement.classList.remove("in-room"); if(r.ac) r.ac.close().catch(() => {}); (r.msgs || []).forEach(m => { if(m.file && m.file.url) URL.revokeObjectURL(m.file.url); }); R = null;
    }
  };

  return {
    /* resolves when the person is back on their page */
    open(o){
      if(R) return Promise.resolve();
      return new Promise(done => {
        const box = document.createElement("div"); box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Lesson room"); document.body.appendChild(box); document.documentElement.classList.add("in-room");
        R = { done, box, $: q => box.querySelector(q), sid: o.sid, student: o.student, side: o.side, cid: uid(), myName: o.side === "teacher" ? o.teacherName : o.student.name, peerName: o.side === "teacher" ? o.student.name : o.teacherName,
          local: {}, remote: {}, err: {}, ch: {}, iceIn: [], parts: {}, inks: [], msgs: [], stage: "talk", micOn: true, camOn: true, hand: false, unread: 0 };
        UI.lobby();
      });
    }
  };
})();
