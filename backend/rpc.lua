-- Functions the webkit side can call as `backend.<name>(...)`.

local logger = require("logger")
local http   = require("http")
local cjson  = require("json")

local PRICES_URL = "https://api.augmentedsteam.com/prices/v2"
local BATCH      = 100
local STEAM_SHOP = 61 -- IsThereAnyDeal's id for the Steam store

---@ffi
--- Round trip check between the store page and the backend.
---@return string
function ping()
    return "pong"
end

local function header(headers, name)
    if not headers then return nil end
    for key, value in pairs(headers) do
        if string.lower(key) == name then return value end
    end
    return nil
end

---@ffi
--- Historical low prices on the Steam store, from Augmented Steam.
--- Requests 100 games per call and stops at the first rate limit, so a blocked
--- service is never hammered. Returns a JSON string:
--- { lowest = { [appid] = cents }, done = n, retryAfter = seconds|nil, error = string|nil }
---@param appidsJson string JSON array of app ids
---@param country string two-letter country code, e.g. "FR"
---@return string
function getLowestPrices(appidsJson, country)
    local ok, appids = pcall(cjson.decode, appidsJson)
    if not ok or type(appids) ~= "table" then
        return cjson.encode({ lowest = {}, done = 0, error = "invalid app id list" })
    end

    local lowest, done = {}, 0
    for first = 1, #appids, BATCH do
        local batch = {}
        for i = first, math.min(first + BATCH - 1, #appids) do batch[#batch + 1] = appids[i] end

        -- Built by hand: the json module would encode the empty lists as {} instead of [].
        local body = string.format('{"country":%s,"apps":%s,"subs":[],"bundles":[],"voucher":true,"shops":[%d]}',
            cjson.encode(country), cjson.encode(batch), STEAM_SHOP)
        local res, err = http.request(PRICES_URL, {
            method = "POST",
            data = body,
            headers = { ["Content-Type"] = "application/json" },
            timeout = 15,
            user_agent = "WishlistSommelier",
        })

        if not res then
            logger:warn("Augmented Steam unreachable: " .. tostring(err))
            return cjson.encode({ lowest = lowest, done = done, error = tostring(err) })
        end

        if res.status == 429 then
            local wait = tonumber(header(res.headers, "retry-after")) or 3600
            logger:warn("Augmented Steam rate limit, retry after " .. wait .. " s")
            return cjson.encode({ lowest = lowest, done = done, retryAfter = wait })
        end

        if res.status ~= 200 then
            return cjson.encode({ lowest = lowest, done = done, error = "HTTP " .. res.status })
        end

        local parsed, data = pcall(cjson.decode, res.body)
        if parsed and type(data) == "table" and type(data.prices) == "table" then
            for key, entry in pairs(data.prices) do
                local appid = string.match(key, "^app/(%d+)$")
                local low = type(entry) == "table" and type(entry.lowest) == "table" and type(entry.lowest.price) == "table" and entry.lowest.price.amountInt
                if appid and type(low) == "number" then lowest[appid] = low end
            end
        end
        done = done + #batch
    end

    logger:info("Historical lows: " .. done .. " games requested")
    return cjson.encode({ lowest = lowest, done = done })
end
