//go:build js && wasm

package main

import (
	"encoding/json"
	"strings"
	"syscall/js"
)

type IncomingReq struct {
	ReqID           string `json:"reqId"`
	Method          string `json:"method"`
	Path            string `json:"path"`
	Body            string `json:"body"`
	VerifiedOwnerID string `json:"verifiedOwnerId"`
}

type OutgoingResp struct {
	Status int         `json:"status"`
	Body   interface{} `json:"body"`
}

func jsonResp(status int, body interface{}) string {
	b, _ := json.Marshal(OutgoingResp{Status: status, Body: body})
	return string(b)
}

type rpcError struct{ msg string }

func (e *rpcError) Error() string { return e.msg }

func callTenantDO(reqID, ownerID, op string, payload interface{}) (string, error) {
	payloadBytes, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}
	done := make(chan struct {
		val string
		err error
	}, 1)

	promise := js.Global().Call("__callTenantDO", reqID, ownerID, op, string(payloadBytes))
	var onFulfilled, onRejected js.Func
	onFulfilled = js.FuncOf(func(this js.Value, args []js.Value) interface{} {
		defer onFulfilled.Release()
		defer onRejected.Release()
		done <- struct {
			val string
			err error
		}{val: args[0].String()}
		return nil
	})
	onRejected = js.FuncOf(func(this js.Value, args []js.Value) interface{} {
		defer onFulfilled.Release()
		defer onRejected.Release()
		msg := "do rpc error"
		if len(args) > 0 {
			msg = args[0].String()
		}
		done <- struct {
			val string
			err error
		}{err: &rpcError{msg: msg}}
		return nil
	})
	promise.Call("then", onFulfilled, onRejected)
	res := <-done
	return res.val, res.err
}

func handleHTTP(req IncomingReq) string {
	if strings.TrimSpace(req.VerifiedOwnerID) == "" || !strings.HasPrefix(req.VerifiedOwnerID, "ba:") {
		return jsonResp(401, map[string]string{"error": "unauthorized"})
	}
	ownerID := req.VerifiedOwnerID

	switch {
	case req.Method == "GET" && req.Path == "/api/v1/me":
		return jsonResp(200, map[string]string{"owner_id": ownerID})

	case req.Method == "GET" && req.Path == "/api/v1/coverage-map":
		raw, err := callTenantDO(req.ReqID, ownerID, "listCoverageMap", map[string]interface{}{})
		if err != nil {
			return jsonResp(500, map[string]string{"error": err.Error()})
		}
		return raw

	case req.Method == "POST" && req.Path == "/api/v1/policies-with-coverage":
		var payload map[string]interface{}
		if err := json.Unmarshal([]byte(req.Body), &payload); err != nil {
			return jsonResp(400, map[string]string{"error": "invalid json"})
		}
		raw, err := callTenantDO(req.ReqID, ownerID, "createPolicyWithCoverage", payload)
		if err != nil {
			return jsonResp(500, map[string]string{"error": err.Error()})
		}
		return raw

	default:
		return jsonResp(404, map[string]string{"error": "not found"})
	}
}

func main() {
	js.Global().Set("__goHandleHTTP", js.FuncOf(func(this js.Value, args []js.Value) interface{} {
		reqJSON := args[0].String()
		var handler js.Func
		handler = js.FuncOf(func(this js.Value, pArgs []js.Value) interface{} {
			resolve := pArgs[0]
			go func() {
				defer handler.Release()
				var req IncomingReq
				if err := json.Unmarshal([]byte(reqJSON), &req); err != nil {
					resolve.Invoke(jsonResp(400, map[string]string{"error": "bad envelope"}))
					return
				}
				resolve.Invoke(handleHTTP(req))
			}()
			return nil
		})
		return js.Global().Get("Promise").New(handler)
	}))
	if cb := js.Global().Get("__onGoWasmReady"); cb.Type() == js.TypeFunction {
		cb.Invoke()
	}
	select {}
}
