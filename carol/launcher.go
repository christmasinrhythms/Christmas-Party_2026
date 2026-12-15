// Build for windows/amd64 or darwin/arm64 and darwin/amd64 with CGO_ENABLED=0.
package main

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

func main() {
	exe, err := os.Executable()
	if err != nil {
		panic(err)
	}
	root := filepath.Join(filepath.Dir(exe), "site")
	if _, err = os.Stat(filepath.Join(root, "start.html")); err != nil {
		fmt.Println("Extract the whole Festival folder before starting.")
		time.Sleep(10 * time.Second)
		return
	}
	addr := "127.0.0.1:18791"
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		c := http.Client{Timeout: time.Second}
		if r, e := c.Get("http://" + addr + "/show-id"); e == nil && r.Header.Get("X-Festival") == "dec-15-2026" {
			launch(addr)
			return
		}
		ln, err = net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			panic(err)
		}
		addr = ln.Addr().String()
	}
	var pairing control
	files := http.FileServer(http.Dir(root))
	server := &http.Server{ReadHeaderTimeout: 5 * time.Second, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host == addr && strings.HasPrefix(r.URL.Path, "/pair/") {
			pairing.local(w, r, root)
			return
		}
		if r.Host != addr || r.Method != "GET" && r.Method != "HEAD" {
			http.Error(w, "Forbidden", 403)
			return
		}
		if r.URL.Path == "/show-id" {
			w.Header().Set("X-Festival", "dec-15-2026")
			return
		}
		w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
		w.Header().Set("X-Frame-Options", "DENY")
		if r.URL.Path == "/" {
			r.URL.Path = "/start.html"
		}
		p := strings.TrimPrefix(r.URL.Path, "/")
		if !fs.ValidPath(p) || strings.ContainsAny(p, ":\\") {
			http.NotFound(w, r)
			return
		}
		if info, err := os.Stat(filepath.Join(root, p)); err != nil || info.IsDir() {
			http.NotFound(w, r)
			return
		}
		files.ServeHTTP(w, r)
	})}
	fmt.Printf("Christmas in Rhythms · http://%s/\nKeep this window open during the show. Press Ctrl+C to exit.\n", addr)
	go launch(addr)
	if err = server.Serve(ln); err != nil {
		panic(err)
	}
}
func launch(addr string) {
	url := "http://" + addr + "/"
	if runtime.GOOS == "windows" {
		exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
	} else {
		exec.Command("open", url).Start()
	}
}

type event struct {
	value string
	time  time.Time
}
type control struct {
	sync.Mutex
	server  *http.Server
	token   string
	expires time.Time
	events  chan event
}

func (c *control) local(w http.ResponseWriter, r *http.Request, root string) {
	if r.Method != "POST" || r.Header.Get("Origin") != "http://"+r.Host || r.Header.Get("X-Festival") != "desk" {
		w.WriteHeader(403)
		return
	}
	c.Lock()
	defer c.Unlock()
	w.Header().Set("Cache-Control", "no-store")
	if r.URL.Path == "/pair/start" {
		if c.server != nil {
			go c.server.Close()
			c.server = nil
		}
		addrs, _ := net.InterfaceAddrs()
		var ip string
		for _, addr := range addrs {
			if x, ok := addr.(*net.IPNet); ok && x.IP.To4() != nil && x.IP.IsPrivate() {
				ip = x.IP.String()
				break
			}
		}
		if len(os.Args) > 1 && os.Args[1] == "--local-remote" {
			ip = "127.0.0.1"
		}
		if ip == "" {
			http.Error(w, "Wi-Fi", 503)
			return
		}
		ln, err := net.Listen("tcp4", ip+":0")
		if err != nil {
			w.WriteHeader(503)
			return
		}
		secret := make([]byte, 24)
		if _, err := rand.Read(secret); err != nil {
			ln.Close()
			w.WriteHeader(503)
			return
		}
		c.token = hex.EncodeToString(secret)
		c.events = make(chan event, 8)
		c.expires = time.Now().Add(45 * time.Second)
		host := ln.Addr().String()
		app := &http.Server{ReadHeaderTimeout: 4 * time.Second, ReadTimeout: 5 * time.Second, IdleTimeout: 15 * time.Second, MaxHeaderBytes: 8192, Handler: http.HandlerFunc(func(out http.ResponseWriter, req *http.Request) {
			out.Header().Set("Cache-Control", "no-store")
			out.Header().Set("X-Frame-Options", "DENY")
			if req.Host != host {
				out.WriteHeader(403)
				return
			}
			if req.Method == "GET" {
				switch req.URL.Path {
				case "/remote.html", "/pair.js", "/show.css":
					http.ServeFile(out, req, filepath.Join(root, req.URL.Path[1:]))
				default:
					http.NotFound(out, req)
				}
				return
			}
			if req.Method != "POST" || req.URL.Path != "/cmd" || req.Header.Get("Origin") != "http://"+host {
				out.WriteHeader(403)
				return
			}
			c.Lock()
			defer c.Unlock()
			if c.server == nil || c.token == "" || req.Header.Get("X-Pair") != c.token || time.Now().After(c.expires) {
				out.WriteHeader(403)
				return
			}
			action := req.Header.Get("X-Action")
			switch action {
			case "ping":
				out.WriteHeader(204)
				return
			case "next", "back", "replay", "hint", "answer", "pause", "start", "prev", "reveal-and-play", "reveal-toggle", "cue-skip", "next-round", "correct", "wrong":
			default:
				out.WriteHeader(400)
				return
			}
			select {
			case c.events <- event{action, time.Now()}:
				out.WriteHeader(204)
			default:
				out.WriteHeader(429)
			}
		})}
		c.server = app
		go app.Serve(ln)
		go func() {
			for {
				time.Sleep(15 * time.Second)
				c.Lock()
				if c.server != app {
					c.Unlock()
					return
				}
				if time.Now().After(c.expires) {
					c.server = nil
					c.token = ""
					c.Unlock()
					app.Close()
					return
				}
				c.Unlock()
			}
		}()
		fmt.Fprintf(w, "http://%s/remote.html#lan/%s", host, c.token)
		return
	}
	if c.server == nil || r.Header.Get("X-Pair") != c.token {
		w.WriteHeader(403)
		return
	}
	if r.URL.Path == "/pair/stop" {
		go c.server.Close()
		c.server = nil
		c.token = ""
		w.WriteHeader(204)
		return
	}
	c.expires = time.Now().Add(45 * time.Second)
	events := c.events
	c.Unlock()
	defer c.Lock()
	select {
	case e := <-events:
		if time.Since(e.time) < 2*time.Second {
			fmt.Fprint(w, e.value)
		}
	case <-time.After(4 * time.Second):
	case <-r.Context().Done():
	}
}
