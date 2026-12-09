using System.Net;
using System.Text;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Logging.Abstractions;
using RescueGuideDB.Persistence;
using WebApplication1.Controllers;
using WebApplication1.Services;

namespace RescueGuideDB.Tests;

public class LocationControllerTests
{
    private static ApplicationDbContext CreateDbContext()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString())
            .Options;
        return new ApplicationDbContext(options);
    }

    private static LocationController CreateController(HttpMessageHandler handler)
    {
        var factory = new StubHttpClientFactory(handler);
        var cache = new MemoryCache(new MemoryCacheOptions());
        var geocodingService = new ReverseGeocodingService(
            factory,
            cache,
            NullLogger<ReverseGeocodingService>.Instance);
        return new LocationController(CreateDbContext(), geocodingService);
    }

    [Theory]
    [InlineData(95, 16.37)]
    [InlineData(-91, 16.37)]
    [InlineData(48.2, 181)]
    [InlineData(48.2, -181)]
    [InlineData(double.NaN, 16.37)]
    [InlineData(48.2, double.PositiveInfinity)]
    public async Task ReverseGeocode_ReturnsBadRequest_ForInvalidCoordinates(double lat, double lng)
    {
        var controller = CreateController(new StubMessageHandler(_ => new HttpResponseMessage(HttpStatusCode.OK)));

        var result = await controller.ReverseGeocode(lat, lng, CancellationToken.None);

        Assert.IsType<BadRequestObjectResult>(result.Result);
    }

    [Fact]
    public async Task ReverseGeocode_ReturnsFormattedAddress_WhenUpstreamSucceeds()
    {
        const string nominatimJson = """
            {
              "display_name": "Stephansplatz 1, 1010 Wien, Österreich",
              "address": {
                "road": "Stephansplatz",
                "house_number": "1",
                "postcode": "1010",
                "city": "Wien"
              }
            }
            """;

        var controller = CreateController(new StubMessageHandler(_ => new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent(nominatimJson, Encoding.UTF8, "application/json")
        }));

        var result = await controller.ReverseGeocode(48.2082, 16.3738, CancellationToken.None);

        var ok = Assert.IsType<OkObjectResult>(result.Result);
        var payload = Assert.IsType<LocationController.ReverseGeocodeResponse>(ok.Value);
        Assert.Equal("Stephansplatz 1, 1010 Wien", payload.Address);
    }

    [Fact]
    public async Task ReverseGeocode_ReturnsNullAddress_WhenUpstreamFails()
    {
        var controller = CreateController(new StubMessageHandler(_ =>
            throw new HttpRequestException("Upstream unavailable")));

        var result = await controller.ReverseGeocode(48.2082, 16.3738, CancellationToken.None);

        var ok = Assert.IsType<OkObjectResult>(result.Result);
        var payload = Assert.IsType<LocationController.ReverseGeocodeResponse>(ok.Value);
        Assert.Null(payload.Address);
    }

    private sealed class StubHttpClientFactory(HttpMessageHandler handler) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(handler, disposeHandler: false)
        {
            BaseAddress = new Uri("https://nominatim.openstreetmap.org/")
        };
    }

    private sealed class StubMessageHandler(Func<HttpRequestMessage, HttpResponseMessage> responder)
        : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            return Task.FromResult(responder(request));
        }
    }
}
