package main

import (
	"fmt"
	"log"
	"net/http"
	"os"
	"time"
)

func main() {
	serve := func(port, body string) error {
		server := &http.Server{
			Addr:              "0.0.0.0:" + port,
			ReadHeaderTimeout: 2 * time.Second,
			Handler: http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", "text/plain; charset=utf-8")
				fmt.Fprintln(w, body)
			}),
		}
		return server.ListenAndServe()
	}

	errors := make(chan error, 2)
	go func() { errors <- serve(os.Getenv("HTTP_PORT"), "Dockbench multi-port QA: primary on 8080") }()
	go func() { errors <- serve("9090", "Dockbench multi-port QA: secondary on 9090") }()
	log.Fatal(<-errors)
}
